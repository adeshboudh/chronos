use serde::{Deserialize, Serialize};

/// SD-5.4 problem codes. `E_*` are errors, `W_*` warnings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub enum ProblemCode {
    #[serde(rename = "E_YAML_PARSE")]
    YamlParse,
    #[serde(rename = "E_KIND")]
    Kind,
    #[serde(rename = "E_FIELD")]
    Field,
    #[serde(rename = "E_DATE_INVARIANT")]
    DateInvariant,
    #[serde(rename = "E_EDTF")]
    Edtf,
    #[serde(rename = "E_RELATION_KIND")]
    RelationKind,
    #[serde(rename = "E_DUP_DIRECTION")]
    DupDirection,
    #[serde(rename = "E_LINK_DANGLING")]
    LinkDangling,
    #[serde(rename = "E_SLUG_DUP")]
    SlugDup,
    #[serde(rename = "W_ASSET_MISSING")]
    AssetMissing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
}

impl ProblemCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ProblemCode::YamlParse => "E_YAML_PARSE",
            ProblemCode::Kind => "E_KIND",
            ProblemCode::Field => "E_FIELD",
            ProblemCode::DateInvariant => "E_DATE_INVARIANT",
            ProblemCode::Edtf => "E_EDTF",
            ProblemCode::RelationKind => "E_RELATION_KIND",
            ProblemCode::DupDirection => "E_DUP_DIRECTION",
            ProblemCode::LinkDangling => "E_LINK_DANGLING",
            ProblemCode::SlugDup => "E_SLUG_DUP",
            ProblemCode::AssetMissing => "W_ASSET_MISSING",
        }
    }

    /// Inverse of `as_str` for rows read back from the index.
    pub fn from_wire(s: &str) -> Option<ProblemCode> {
        Some(match s {
            "E_YAML_PARSE" => ProblemCode::YamlParse,
            "E_KIND" => ProblemCode::Kind,
            "E_FIELD" => ProblemCode::Field,
            "E_DATE_INVARIANT" => ProblemCode::DateInvariant,
            "E_EDTF" => ProblemCode::Edtf,
            "E_RELATION_KIND" => ProblemCode::RelationKind,
            "E_DUP_DIRECTION" => ProblemCode::DupDirection,
            "E_LINK_DANGLING" => ProblemCode::LinkDangling,
            "E_SLUG_DUP" => ProblemCode::SlugDup,
            "W_ASSET_MISSING" => ProblemCode::AssetMissing,
            _ => return None,
        })
    }

    pub fn severity(self) -> Severity {
        match self {
            ProblemCode::LinkDangling | ProblemCode::AssetMissing => Severity::Warning,
            _ => Severity::Error,
        }
    }
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Problem {
    pub code: ProblemCode,
    /// Denormalized copy of `code.severity()` (filled by `Problem::new`);
    /// never set independently.
    pub severity: Severity,
    pub message: String,
    /// Vault-relative path, e.g. "events/chatgpt-launch.md".
    pub file_path: String,
    pub node_id: Option<String>,
}

impl Problem {
    pub fn new(
        code: ProblemCode,
        file_path: impl Into<String>,
        node_id: Option<&str>,
        message: impl Into<String>,
    ) -> Self {
        Problem {
            code,
            severity: code.severity(),
            message: message.into(),
            file_path: file_path.into(),
            node_id: node_id.map(str::to_owned),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_have_stable_strings_and_severities() {
        assert_eq!(ProblemCode::YamlParse.as_str(), "E_YAML_PARSE");
        assert_eq!(ProblemCode::DateInvariant.as_str(), "E_DATE_INVARIANT");
        assert_eq!(ProblemCode::AssetMissing.as_str(), "W_ASSET_MISSING");
        assert_eq!(ProblemCode::LinkDangling.severity(), Severity::Warning);
        assert_eq!(ProblemCode::AssetMissing.severity(), Severity::Warning);
        assert_eq!(ProblemCode::Edtf.severity(), Severity::Error);
    }

    #[test]
    fn problem_constructor_fills_severity() {
        let p = Problem::new(
            ProblemCode::Field,
            "events/x.md",
            Some("x"),
            "missing title",
        );
        assert_eq!(p.severity, Severity::Error);
        assert_eq!(p.node_id.as_deref(), Some("x"));
    }

    #[test]
    fn serde_uses_wire_strings() {
        let p = Problem::new(ProblemCode::YamlParse, "events/x.md", None, "m");
        let yaml = serde_yaml_ng::to_string(&p).unwrap();
        assert!(yaml.contains("E_YAML_PARSE"), "{yaml}");
        let back: Problem = serde_yaml_ng::from_str(&yaml).unwrap();
        assert_eq!(back, p);
    }

    #[test]
    fn from_wire_round_trips_every_code() {
        for code in [
            ProblemCode::YamlParse,
            ProblemCode::Kind,
            ProblemCode::Field,
            ProblemCode::DateInvariant,
            ProblemCode::Edtf,
            ProblemCode::RelationKind,
            ProblemCode::DupDirection,
            ProblemCode::LinkDangling,
            ProblemCode::SlugDup,
            ProblemCode::AssetMissing,
        ] {
            assert_eq!(ProblemCode::from_wire(code.as_str()), Some(code));
        }
        assert_eq!(ProblemCode::from_wire("E_NOPE"), None);
        assert_eq!(Severity::Error.as_str(), "error");
        assert_eq!(Severity::Warning.as_str(), "warning");
    }

    #[test]
    fn serde_matches_as_str_for_every_code() {
        use ProblemCode::*;
        for code in [
            YamlParse,
            Kind,
            Field,
            DateInvariant,
            Edtf,
            RelationKind,
            DupDirection,
            LinkDangling,
            SlugDup,
            AssetMissing,
        ] {
            let s = serde_yaml_ng::to_string(&code).unwrap();
            assert_eq!(s.trim(), code.as_str());
            assert_eq!(Problem::new(code, "f", None, "m").severity, code.severity());
        }
    }
}
