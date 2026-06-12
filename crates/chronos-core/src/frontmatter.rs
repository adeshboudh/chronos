//! The only module that touches YAML (SD file-structure rule).

/// Split `---\n<yaml>\n---\n<body>` into (yaml, body).
/// Returns None when delimiters are missing/unclosed (caller emits E_YAML_PARSE).
pub fn split_frontmatter(content: &str) -> Option<(&str, &str)> {
    let rest = content
        .strip_prefix("---\n")
        .or_else(|| content.strip_prefix("---\r\n"))?;
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == "---" {
            let yaml = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return Some((yaml, body));
        }
        offset += line.len();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_basic() {
        let (yaml, body) = split_frontmatter("---\nkind: event\n---\nBody text\n").unwrap();
        assert_eq!(yaml, "kind: event\n");
        assert_eq!(body, "Body text\n");
    }

    #[test]
    fn split_empty_body_and_eof_delimiter() {
        let (yaml, body) = split_frontmatter("---\nkind: event\n---\n").unwrap();
        assert_eq!(body, "");
        let (yaml2, body2) = split_frontmatter("---\nkind: event\n---").unwrap();
        assert_eq!(yaml2, "kind: event\n");
        assert_eq!(body2, "");
    }

    #[test]
    fn split_rejects_missing_delimiters() {
        assert!(split_frontmatter("kind: event\n").is_none());
        assert!(split_frontmatter("---\nkind: event\n").is_none());
        assert!(split_frontmatter("").is_none());
    }

    #[test]
    fn split_body_may_contain_dashes() {
        let content = "---\nkind: event\n---\ntext\n---\nmore\n";
        let (_, body) = split_frontmatter(content).unwrap();
        assert_eq!(body, "text\n---\nmore\n");
    }
}
