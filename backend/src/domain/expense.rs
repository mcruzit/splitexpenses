use std::collections::{BTreeMap, HashSet};

use chrono::{Local, NaiveDate};
use rust_decimal::prelude::ToPrimitive;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::domain::currency::round_money;
use crate::error::{AppError, AppResult};

pub const VALID_CATEGORIES: &[&str] = &[
    "comida",
    "transporte",
    "alojamiento",
    "compras",
    "salidas",
    "otros",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum SplitInput {
    Detailed {
        person_id: i32,
        #[serde(default)]
        amount: Option<Decimal>,
    },
    PersonId(i32),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SplitAmount {
    pub person_id: i32,
    #[serde(with = "rust_decimal::serde::float")]
    pub amount: Decimal,
}

pub fn normalize_category(raw: Option<&str>) -> &'static str {
    let Some(val) = raw else {
        return "otros";
    };
    let lower = val.trim().to_ascii_lowercase();
    for &cat in VALID_CATEGORIES {
        if cat == lower {
            return cat;
        }
    }
    "otros"
}

pub fn normalize_date(raw: Option<&str>) -> NaiveDate {
    if let Some(s) = raw {
        let trimmed = s.trim();
        if trimmed.len() == 10 {
            if let Ok(parsed) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
                return parsed;
            }
        }
    }
    Local::now().date_naive()
}

pub fn build_validated_splits(
    amount: Decimal,
    split_type: Option<&str>,
    splits: Option<&[SplitInput]>,
    group_person_ids: &[i32],
) -> AppResult<(&'static str, Vec<SplitAmount>)> {
    let amount_num = round_money(amount);
    if amount_num <= Decimal::ZERO {
        return Err(AppError::bad_request(
            "INVALID_AMOUNT",
            "El monto debe ser mayor a cero.",
        ));
    }

    let valid_ids: HashSet<i32> = group_person_ids.iter().copied().collect();
    if valid_ids.is_empty() {
        return Err(AppError::bad_request(
            "NO_PEOPLE_IN_GROUP",
            "El grupo no tiene personas registradas.",
        ));
    }

    let normalized_type = if split_type == Some("exact") {
        "exact"
    } else {
        "equal"
    };

    if normalized_type == "equal" {
        let mut participant_ids = Vec::new();
        if let Some(items) = splits.filter(|s| !s.is_empty()) {
            let mut seen = HashSet::new();
            for item in items {
                let pid = match item {
                    SplitInput::Detailed { person_id, .. } => *person_id,
                    SplitInput::PersonId(pid) => *pid,
                };
                if valid_ids.contains(&pid) && seen.insert(pid) {
                    participant_ids.push(pid);
                }
            }
        } else {
            participant_ids.extend(group_person_ids.iter().copied());
        }

        if participant_ids.is_empty() {
            return Err(AppError::bad_request(
                "EMPTY_PARTICIPANTS",
                "Selecciona al menos una persona para dividir el gasto.",
            ));
        }

        let hundred = Decimal::from(100);
        let total_cents = (amount_num * hundred)
            .round()
            .to_i64()
            .ok_or_else(|| AppError::bad_request("INVALID_AMOUNT", "El monto está fuera de rango."))?;
        let count = participant_ids.len() as i64;
        let base_cents = total_cents.div_euclid(count);
        let remainder_cents = total_cents.rem_euclid(count);

        let normalized_splits = participant_ids
            .into_iter()
            .enumerate()
            .map(|(idx, person_id)| {
                let extra = if (idx as i64) < remainder_cents { 1 } else { 0 };
                let cents = base_cents + extra;
                SplitAmount {
                    person_id,
                    amount: round_money(Decimal::new(cents, 2)),
                }
            })
            .collect();

        return Ok(("equal", normalized_splits));
    }

    // Modo montos desiguales ('exact')
    let Some(items) = splits.filter(|s| !s.is_empty()) else {
        return Err(AppError::bad_request(
            "MISSING_EXACT_SPLITS",
            "Debes indicar los montos individuales para una división desigual.",
        ));
    };

    let mut aggregated: BTreeMap<i32, Decimal> = BTreeMap::new();
    for item in items {
        let (pid, raw_amount) = match item {
            SplitInput::Detailed { person_id, amount } => {
                let amt = amount.ok_or_else(|| {
                    AppError::bad_request(
                        "INVALID_SPLIT_AMOUNT",
                        "Los montos individuales son requeridos en una división desigual.",
                    )
                })?;
                (*person_id, amt)
            }
            SplitInput::PersonId(_) => {
                return Err(AppError::bad_request(
                    "INVALID_SPLIT_FORMAT",
                    "Debes indicar los montos individuales para una división desigual.",
                ));
            }
        };

        if !valid_ids.contains(&pid) {
            return Err(AppError::bad_request(
                "INVALID_PARTICIPANT",
                "Uno de los participantes no pertenece al grupo.",
            ));
        }
        if raw_amount < Decimal::ZERO {
            return Err(AppError::bad_request(
                "NEGATIVE_SPLIT_AMOUNT",
                "Los montos individuales no pueden ser negativos.",
            ));
        }

        let rounded = round_money(raw_amount);
        if rounded > Decimal::ZERO {
            aggregated
                .entry(pid)
                .and_modify(|acc| *acc = round_money(*acc + rounded))
                .or_insert(rounded);
        }
    }

    if aggregated.is_empty() {
        return Err(AppError::bad_request(
            "EMPTY_EXACT_SPLITS",
            "Al menos una persona debe tener un monto mayor a cero.",
        ));
    }

    let mut sum = Decimal::ZERO;
    let mut normalized_splits = Vec::with_capacity(aggregated.len());
    for (person_id, split_amount) in aggregated {
        sum += split_amount;
        normalized_splits.push(SplitAmount {
            person_id,
            amount: split_amount,
        });
    }
    sum = round_money(sum);

    let tolerance = Decimal::new(2, 2); // 0.02
    if (sum - amount_num).abs() > tolerance {
        return Err(AppError::bad_request(
            "SPLIT_SUM_MISMATCH",
            format!(
                "La suma de los montos individuales ({:.2}) debe coincidir con el total del gasto ({:.2}).",
                sum, amount_num
            ),
        ));
    }

    Ok(("exact", normalized_splits))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn normalizes_categories_and_dates() {
        assert_eq!(normalize_category(Some("COMIDA")), "comida");
        assert_eq!(normalize_category(Some(" transporte ")), "transporte");
        assert_eq!(normalize_category(Some("unknown")), "otros");
        assert_eq!(normalize_category(None), "otros");

        assert_eq!(
            normalize_date(Some("2026-05-14")),
            NaiveDate::from_ymd_opt(2026, 5, 14).unwrap()
        );
        assert_eq!(normalize_date(Some("invalid")), Local::now().date_naive());
    }

    #[test]
    fn equal_split_distributes_remainder_cents() {
        let (kind, splits) = build_validated_splits(d("100"), Some("equal"), None, &[1, 2, 3])
            .expect("valid split");
        assert_eq!(kind, "equal");
        assert_eq!(
            splits,
            vec![
                SplitAmount {
                    person_id: 1,
                    amount: d("33.34")
                },
                SplitAmount {
                    person_id: 2,
                    amount: d("33.33")
                },
                SplitAmount {
                    person_id: 3,
                    amount: d("33.33")
                },
            ]
        );
    }

    #[test]
    fn equal_split_accepts_ids_and_deduplicates() {
        let inputs = vec![
            SplitInput::PersonId(2),
            SplitInput::Detailed {
                person_id: 2,
                amount: None,
            },
            SplitInput::PersonId(3),
            SplitInput::PersonId(999), // fuera del grupo -> ignorado
        ];
        let (kind, splits) =
            build_validated_splits(d("50"), None, Some(&inputs), &[1, 2, 3]).unwrap();
        assert_eq!(kind, "equal");
        assert_eq!(splits.len(), 2);
        assert_eq!(splits[0].person_id, 2);
        assert_eq!(splits[0].amount, d("25"));
        assert_eq!(splits[1].person_id, 3);
        assert_eq!(splits[1].amount, d("25"));
    }

    #[test]
    fn exact_split_aggregates_and_allows_small_tolerance() {
        let inputs = vec![
            SplitInput::Detailed {
                person_id: 1,
                amount: Some(d("30")),
            },
            SplitInput::Detailed {
                person_id: 1,
                amount: Some(d("10")),
            },
            SplitInput::Detailed {
                person_id: 2,
                amount: Some(d("59.99")),
            },
            SplitInput::Detailed {
                person_id: 3,
                amount: Some(d("0")),
            },
        ];
        let (kind, splits) =
            build_validated_splits(d("100"), Some("exact"), Some(&inputs), &[1, 2, 3]).unwrap();
        assert_eq!(kind, "exact");
        assert_eq!(
            splits,
            vec![
                SplitAmount {
                    person_id: 1,
                    amount: d("40")
                },
                SplitAmount {
                    person_id: 2,
                    amount: d("59.99")
                },
            ]
        );
    }

    #[test]
    fn exact_split_rejects_mismatch_negative_and_outsider() {
        let mismatch = vec![
            SplitInput::Detailed {
                person_id: 1,
                amount: Some(d("50")),
            },
            SplitInput::Detailed {
                person_id: 2,
                amount: Some(d("49.97")),
            },
        ];
        assert!(build_validated_splits(d("100"), Some("exact"), Some(&mismatch), &[1, 2]).is_err());

        let negative = vec![SplitInput::Detailed {
            person_id: 1,
            amount: Some(d("-10")),
        }];
        assert!(build_validated_splits(d("100"), Some("exact"), Some(&negative), &[1, 2]).is_err());

        let outsider = vec![SplitInput::Detailed {
            person_id: 99,
            amount: Some(d("100")),
        }];
        assert!(build_validated_splits(d("100"), Some("exact"), Some(&outsider), &[1, 2]).is_err());
    }
}
