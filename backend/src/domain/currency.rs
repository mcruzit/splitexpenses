use rust_decimal::{Decimal, RoundingStrategy};

pub const VALID_CURRENCIES: &[&str] = &["ARS", "BRL", "USD", "EUR"];

/// Normaliza un código de moneda con fallback a `"ARS"` para mantener compatibilidad.
pub fn normalize_currency(raw: Option<&str>) -> &'static str {
    parse_strict_currency(raw).unwrap_or("ARS")
}

/// Parsea estrictamente una moneda soportada (`ARS`, `BRL`, `USD`, `EUR` y alias `$`, `R`, `R$`).
/// Devuelve `None` si la entrada es vacía o no pertenece a las monedas soportadas.
pub fn parse_strict_currency(raw: Option<&str>) -> Option<&'static str> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed == "$" {
        return Some("ARS");
    }
    if trimmed == "R" || trimmed == "R$" {
        return Some("BRL");
    }
    match trimmed.to_ascii_uppercase().as_str() {
        "ARS" => Some("ARS"),
        "BRL" => Some("BRL"),
        "USD" => Some("USD"),
        "EUR" => Some("EUR"),
        _ => None,
    }
}

pub fn round_money(value: Decimal) -> Decimal {
    value
        .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
        .normalize()
}

pub fn round_rate(value: Decimal) -> Decimal {
    value
        .round_dp_with_strategy(6, RoundingStrategy::MidpointAwayFromZero)
        .normalize()
}

pub fn format_money_fixed(value: Decimal) -> String {
    format!(
        "{:.2}",
        value.round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero)
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn normalizes_aliases_and_case() {
        assert_eq!(normalize_currency(Some("$")), "ARS");
        assert_eq!(normalize_currency(Some(" R ")), "BRL");
        assert_eq!(normalize_currency(Some("R$")), "BRL");
        assert_eq!(normalize_currency(Some("usd")), "USD");
        assert_eq!(normalize_currency(Some("Eur")), "EUR");
        assert_eq!(normalize_currency(Some("ars")), "ARS");
        assert_eq!(normalize_currency(Some("GBP")), "ARS");
        assert_eq!(normalize_currency(None), "ARS");
        assert_eq!(normalize_currency(Some("   ")), "ARS");
    }

    #[test]
    fn strict_currency_rejects_unknown_and_empty() {
        assert_eq!(parse_strict_currency(Some("$")), Some("ARS"));
        assert_eq!(parse_strict_currency(Some("R$")), Some("BRL"));
        assert_eq!(parse_strict_currency(Some("usd")), Some("USD"));
        assert_eq!(parse_strict_currency(Some("eur")), Some("EUR"));
        assert_eq!(parse_strict_currency(Some("JPY")), None);
        assert_eq!(parse_strict_currency(Some("")), None);
        assert_eq!(parse_strict_currency(None), None);
    }

    #[test]
    fn rounds_money_and_rate_exact() {
        assert_eq!(round_money(d("10.005")), d("10.01"));
        assert_eq!(round_money(d("10.004")), d("10"));
        assert_eq!(round_money(d("-10.005")), d("-10.01"));
        assert_eq!(round_rate(d("1234.5678905")), d("1234.567891"));
        assert_eq!(round_rate(d("0.0008333333")), d("0.000833"));
        assert_eq!(format_money_fixed(d("10.5")), "10.50");
        assert_eq!(format_money_fixed(d("10")), "10.00");
    }
}
