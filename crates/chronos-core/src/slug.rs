//! Slug IDs (§8.5, SD-5.6): lowercase kebab, vault-global uniqueness.

/// Title -> slug: ASCII-fold, lowercase, non-alphanumerics collapse to '-'.
pub fn slugify(title: &str) -> String {
    let ascii = deunicode::deunicode(title);
    let mut out = String::with_capacity(ascii.len());
    let mut pending_hyphen = false;
    for c in ascii.chars() {
        if c.is_ascii_alphanumeric() {
            if pending_hyphen && !out.is_empty() {
                out.push('-');
            }
            pending_hyphen = false;
            out.push(c.to_ascii_lowercase());
        } else {
            pending_hyphen = true;
        }
    }
    if out.is_empty() {
        "untitled".to_string()
    } else {
        out
    }
}

/// First free slug: `base`, then `base-2`, `base-3`, ...
pub fn dedupe(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_string();
    }
    let mut n = 2u32;
    loop {
        let candidate = format!("{base}-{n}");
        if !taken(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugify_basics() {
        assert_eq!(slugify("ChatGPT Launch"), "chatgpt-launch");
        assert_eq!(
            slugify("Attention Is All You Need — Paper"),
            "attention-is-all-you-need-paper"
        );
        assert_eq!(slugify("  spaces   everywhere  "), "spaces-everywhere");
        assert_eq!(
            slugify("RBI's 2016 (demonetization!) move"),
            "rbi-s-2016-demonetization-move"
        );
    }

    #[test]
    fn slugify_transliterates() {
        assert_eq!(slugify("Café Müller"), "cafe-muller");
        assert_eq!(slugify("Jawaharlal Nehru"), "jawaharlal-nehru");
    }

    #[test]
    fn slugify_never_empty() {
        assert_eq!(slugify(""), "untitled");
        assert_eq!(slugify("???"), "untitled");
    }

    #[test]
    fn dedupe_appends_counter() {
        let existing = ["chatgpt-launch", "chatgpt-launch-2"];
        let taken = |s: &str| existing.contains(&s);
        assert_eq!(dedupe("new-slug", taken), "new-slug");
        assert_eq!(dedupe("chatgpt-launch", taken), "chatgpt-launch-3");
    }
}
