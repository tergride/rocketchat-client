pub fn valid(account: &str) -> bool {
    account.len() == 64
        && account
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

pub fn identifier(account: &str, id: i32) -> Option<String> {
    (valid(account) && id > 1).then(|| format!("rc.{account}.{id}"))
}

pub fn parse(input: &str) -> Option<(&str, i32)> {
    let (account, value) = input.strip_prefix("rc.")?.split_once('.')?;
    let id = value.parse::<i32>().ok()?;
    (valid(account) && id > 1 && id.to_string() == value).then_some((account, id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mac_notification_keys_are_scoped_and_canonical() {
        let own = "a".repeat(64);
        let other = "a".repeat(63) + "b";
        let key = identifier(&own, 20).unwrap();
        assert_eq!(parse(&key), Some((own.as_str(), 20)));
        assert_ne!(identifier(&other, 20), Some(key));
        for id in ["0", "1", "0020", "-1", "20.1", "99999999999", ""] {
            assert_eq!(parse(&format!("rc.{own}.{id}")), None);
        }
        assert!(parse(&format!("{own}.123")).is_none());
        assert!(identifier("user", 4000).is_none());
        assert!(identifier(&own.to_uppercase(), 3).is_none());
    }
}
