use serde::{Deserialize, Serialize};

/// SD-5.4 problem codes. `E_*` are errors, `W_*` warnings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProblemCode {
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
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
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

    pub fn severity(self) -> Severity {
        match self {
            ProblemCode::LinkDangling | ProblemCode::AssetMissing => Severity::Warning,
            _ => Severity::Error,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Problem {
    pub code: ProblemCode,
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
        let p = Problem::new(ProblemCode::Field, "events/x.md", Some("x"), "missing title");
        assert_eq!(p.severity, Severity::Error);
        assert_eq!(p.node_id.as_deref(), Some("x"));
    }
}
