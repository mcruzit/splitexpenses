use std::collections::{BTreeMap, HashMap};

use rust_decimal::Decimal;
use serde::Serialize;

use crate::domain::currency::{normalize_currency, round_money};
use crate::domain::expense::SplitAmount;

#[derive(Debug, Clone)]
pub struct PersonBrief {
    pub id: i32,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct DebtExpenseInput {
    pub person_id: Option<i32>,
    pub amount: Decimal,
    pub currency: String,
    pub exchange_rate: Option<Decimal>,
    pub splits: Vec<SplitAmount>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PersonBalance {
    pub person_id: i32,
    pub name: String,
    #[serde(with = "rust_decimal::serde::float")]
    pub balance: Decimal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ComputedDebt {
    pub from_person_id: i32,
    pub to_person_id: i32,
    #[serde(with = "rust_decimal::serde::float")]
    pub amount: Decimal,
    pub currency: String,
}

#[derive(Debug, Clone)]
pub struct BalancesAndDebts {
    pub balances_by_currency: BTreeMap<String, Vec<PersonBalance>>,
    pub debts: Vec<ComputedDebt>,
}

pub fn convert_with_splits(
    amount: Decimal,
    splits: &[SplitAmount],
    rate: Decimal,
) -> (Decimal, Vec<SplitAmount>) {
    let safe_rate = if rate > Decimal::ZERO {
        rate
    } else {
        Decimal::ONE
    };
    let converted_amount = round_money(amount * safe_rate);

    if splits.is_empty() {
        return (converted_amount, Vec::new());
    }

    let mut converted_splits: Vec<SplitAmount> = splits
        .iter()
        .map(|s| SplitAmount {
            person_id: s.person_id,
            amount: round_money(s.amount * safe_rate),
        })
        .collect();

    let sum = round_money(converted_splits.iter().map(|s| s.amount).sum());
    let diff = round_money(converted_amount - sum);
    if diff != Decimal::ZERO {
        if let Some(first) = converted_splits.first_mut() {
            first.amount = round_money(first.amount + diff);
        }
    }

    (converted_amount, converted_splits)
}

pub fn compute_consolidated_total(
    expenses: &[DebtExpenseInput],
    default_currency: &str,
) -> Option<Decimal> {
    if expenses.is_empty() {
        return Some(Decimal::ZERO);
    }
    let target = normalize_currency(Some(default_currency));
    let mut sum = Decimal::ZERO;

    for expense in expenses {
        let curr = normalize_currency(Some(&expense.currency));
        if curr == target {
            sum += expense.amount;
        } else if let Some(rate) = expense.exchange_rate.filter(|r| *r > Decimal::ZERO) {
            sum += expense.amount * rate;
        } else {
            return None;
        }
    }

    Some(round_money(sum))
}

#[derive(Debug, Clone)]
struct SettlementEntry {
    id: i32,
    amount: Decimal,
}

pub fn compute_balances_and_debts(
    people: &[PersonBrief],
    expenses: &[DebtExpenseInput],
    settlement_mode: &str,
    default_currency: &str,
) -> BalancesAndDebts {
    let mut balances_by_currency: BTreeMap<String, Vec<PersonBalance>> = BTreeMap::new();
    let mut all_debts: Vec<ComputedDebt> = Vec::new();

    if people.is_empty() || expenses.is_empty() {
        return BalancesAndDebts {
            balances_by_currency,
            debts: all_debts,
        };
    }

    let is_consolidated = settlement_mode == "consolidated";
    let target_currency = normalize_currency(Some(default_currency));

    let mut expenses_by_currency: BTreeMap<String, Vec<DebtExpenseInput>> = BTreeMap::new();

    for expense in expenses {
        if is_consolidated {
            let curr = normalize_currency(Some(&expense.currency));
            let rate = if curr == target_currency {
                Decimal::ONE
            } else {
                expense
                    .exchange_rate
                    .filter(|r| *r > Decimal::ZERO)
                    .unwrap_or(Decimal::ONE)
            };
            let (converted_amount, converted_splits) =
                convert_with_splits(expense.amount, &expense.splits, rate);
            expenses_by_currency
                .entry(target_currency.to_string())
                .or_default()
                .push(DebtExpenseInput {
                    person_id: expense.person_id,
                    amount: converted_amount,
                    currency: target_currency.to_string(),
                    exchange_rate: Some(Decimal::ONE),
                    splits: converted_splits,
                });
        } else {
            let curr = normalize_currency(Some(&expense.currency));
            expenses_by_currency
                .entry(curr.to_string())
                .or_default()
                .push(expense.clone());
        }
    }

    let threshold = Decimal::new(1, 2); // 0.01
    let people_count = Decimal::from(people.len() as i64);

    for (currency, currency_expenses) in expenses_by_currency {
        let mut balance_map: HashMap<i32, Decimal> =
            people.iter().map(|p| (p.id, Decimal::ZERO)).collect();

        for expense in &currency_expenses {
            if let Some(payer_id) = expense.person_id {
                if let Some(entry) = balance_map.get_mut(&payer_id) {
                    *entry += expense.amount;
                }
            }

            if !expense.splits.is_empty() {
                for split in &expense.splits {
                    if let Some(entry) = balance_map.get_mut(&split.person_id) {
                        *entry -= split.amount;
                    }
                }
            } else {
                let share = expense.amount / people_count;
                for person in people {
                    if let Some(entry) = balance_map.get_mut(&person.id) {
                        *entry -= share;
                    }
                }
            }
        }

        let currency_balances: Vec<PersonBalance> = people
            .iter()
            .map(|person| {
                let bal = balance_map.get(&person.id).copied().unwrap_or(Decimal::ZERO);
                PersonBalance {
                    person_id: person.id,
                    name: person.name.clone(),
                    balance: round_money(bal),
                }
            })
            .collect();
        balances_by_currency.insert(currency.clone(), currency_balances);

        if people.len() < 2 {
            continue;
        }

        let mut debtors: Vec<SettlementEntry> = Vec::new();
        let mut creditors: Vec<SettlementEntry> = Vec::new();

        for (&person_id, &balance) in &balance_map {
            let rounded = round_money(balance);
            if rounded < -threshold {
                debtors.push(SettlementEntry {
                    id: person_id,
                    amount: -rounded,
                });
            } else if rounded > threshold {
                creditors.push(SettlementEntry {
                    id: person_id,
                    amount: rounded,
                });
            }
        }

        debtors.sort_by(|a, b| b.amount.cmp(&a.amount).then_with(|| a.id.cmp(&b.id)));
        creditors.sort_by(|a, b| b.amount.cmp(&a.amount).then_with(|| a.id.cmp(&b.id)));

        let mut i = 0usize;
        let mut j = 0usize;
        while i < debtors.len() && j < creditors.len() {
            let transfer = round_money(debtors[i].amount.min(creditors[j].amount));
            if transfer > threshold {
                all_debts.push(ComputedDebt {
                    from_person_id: debtors[i].id,
                    to_person_id: creditors[j].id,
                    amount: transfer,
                    currency: currency.clone(),
                });
            }

            debtors[i].amount = round_money(debtors[i].amount - transfer);
            creditors[j].amount = round_money(creditors[j].amount - transfer);

            if debtors[i].amount < threshold {
                i += 1;
            }
            if creditors[j].amount < threshold {
                j += 1;
            }
        }
    }

    BalancesAndDebts {
        balances_by_currency,
        debts: all_debts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    fn sample_people() -> Vec<PersonBrief> {
        vec![
            PersonBrief {
                id: 1,
                name: "Ana".to_string(),
            },
            PersonBrief {
                id: 2,
                name: "Beto".to_string(),
            },
            PersonBrief {
                id: 3,
                name: "Cami".to_string(),
            },
        ]
    }

    #[test]
    fn convert_with_splits_fixes_rounding_difference_on_first_split() {
        let splits = vec![
            SplitAmount {
                person_id: 1,
                amount: d("33.34"),
            },
            SplitAmount {
                person_id: 2,
                amount: d("33.33"),
            },
            SplitAmount {
                person_id: 3,
                amount: d("33.33"),
            },
        ];
        let (converted_amount, converted_splits) =
            convert_with_splits(d("100"), &splits, d("1.17"));
        assert_eq!(converted_amount, d("117"));
        let sum: Decimal = converted_splits.iter().map(|s| s.amount).sum();
        assert_eq!(round_money(sum), converted_amount);
    }

    #[test]
    fn computes_consolidated_total_and_handles_missing_rates() {
        let expenses = vec![
            DebtExpenseInput {
                person_id: Some(1),
                amount: d("1000"),
                currency: "ARS".to_string(),
                exchange_rate: Some(d("1")),
                splits: vec![],
            },
            DebtExpenseInput {
                person_id: Some(2),
                amount: d("10"),
                currency: "USD".to_string(),
                exchange_rate: Some(d("1200")),
                splits: vec![],
            },
        ];
        assert_eq!(
            compute_consolidated_total(&expenses, "ARS"),
            Some(d("13000"))
        );

        let missing_rate = vec![DebtExpenseInput {
            person_id: Some(2),
            amount: d("10"),
            currency: "USD".to_string(),
            exchange_rate: None,
            splits: vec![],
        }];
        assert_eq!(compute_consolidated_total(&missing_rate, "ARS"), None);
        assert_eq!(compute_consolidated_total(&[], "ARS"), Some(Decimal::ZERO));
    }

    #[test]
    fn computes_per_currency_debts_with_deterministic_greedy_order() {
        let people = sample_people();
        let expenses = vec![DebtExpenseInput {
            person_id: Some(1),
            amount: d("300"),
            currency: "ARS".to_string(),
            exchange_rate: Some(d("1")),
            splits: vec![],
        }];

        let res = compute_balances_and_debts(&people, &expenses, "per_currency", "ARS");
        let ars = &res.balances_by_currency["ARS"];
        assert_eq!(ars[0].balance, d("200"));
        assert_eq!(ars[1].balance, d("-100"));
        assert_eq!(ars[2].balance, d("-100"));

        assert_eq!(
            res.debts,
            vec![
                ComputedDebt {
                    from_person_id: 2,
                    to_person_id: 1,
                    amount: d("100"),
                    currency: "ARS".to_string(),
                },
                ComputedDebt {
                    from_person_id: 3,
                    to_person_id: 1,
                    amount: d("100"),
                    currency: "ARS".to_string(),
                },
            ]
        );
    }

    #[test]
    fn computes_consolidated_debts_across_currencies() {
        let people = vec![
            PersonBrief {
                id: 1,
                name: "Ana".to_string(),
            },
            PersonBrief {
                id: 2,
                name: "Beto".to_string(),
            },
        ];
        let expenses = vec![
            DebtExpenseInput {
                person_id: Some(1),
                amount: d("1000"),
                currency: "ARS".to_string(),
                exchange_rate: Some(d("1")),
                splits: vec![
                    SplitAmount {
                        person_id: 1,
                        amount: d("500"),
                    },
                    SplitAmount {
                        person_id: 2,
                        amount: d("500"),
                    },
                ],
            },
            DebtExpenseInput {
                person_id: Some(2),
                amount: d("10"),
                currency: "USD".to_string(),
                exchange_rate: Some(d("1000")),
                splits: vec![
                    SplitAmount {
                        person_id: 1,
                        amount: d("5"),
                    },
                    SplitAmount {
                        person_id: 2,
                        amount: d("5"),
                    },
                ],
            },
        ];

        let res = compute_balances_and_debts(&people, &expenses, "consolidated", "ARS");
        assert_eq!(res.balances_by_currency.len(), 1);
        assert_eq!(
            res.debts,
            vec![ComputedDebt {
                from_person_id: 1,
                to_person_id: 2,
                amount: d("4500"),
                currency: "ARS".to_string(),
            }]
        );
    }

    #[test]
    fn single_person_produces_balances_but_no_debts() {
        let people = vec![PersonBrief {
            id: 1,
            name: "Ana".to_string(),
        }];
        let expenses = vec![DebtExpenseInput {
            person_id: Some(1),
            amount: d("500"),
            currency: "ARS".to_string(),
            exchange_rate: Some(d("1")),
            splits: vec![],
        }];

        let res = compute_balances_and_debts(&people, &expenses, "per_currency", "ARS");
        assert_eq!(res.balances_by_currency["ARS"][0].balance, Decimal::ZERO);
        assert!(res.debts.is_empty());
    }
}
