//! File-local validation (SD-5.4). Cross-file rules live in chronos-index (plan 2).

use crate::model::{Node, Relation};
use crate::problem::{Problem, ProblemCode};

pub fn validate_node(node: &Node, file_path: &str) -> Vec<Problem> {
    let mut problems = Vec::new();
    let kind = node.kind();
    for (i, link) in node.links().iter().enumerate() {
        if !link.relation.allowed_from(kind) {
            problems.push(Problem::new(
                ProblemCode::RelationKind,
                file_path,
                Some(node.id()),
                format!(
                    "links[{i}]: {} cannot originate from a {} (§5.6)",
                    link.relation.as_str(),
                    kind.as_str()
                ),
            ));
        }
        if link.role.is_some() && link.relation != Relation::Involves {
            problems.push(Problem::new(
                ProblemCode::Field,
                file_path,
                Some(node.id()),
                format!("links[{i}]: role is only valid on involves (§5.6)"),
            ));
        }
    }
    problems
}

#[cfg(test)]
mod tests {
    use crate::frontmatter::parse_node;
    use crate::problem::ProblemCode;

    #[test]
    fn from_side_relation_violation_is_flagged() {
        let y = "---\nkind: entity\nname: OpenAI\ntype: org\nlinks:\n  - to: chatgpt-launch\n    relation: causes\n---\n";
        let out = parse_node("openai", "entities/openai.md", y);
        assert!(
            out.node.is_some(),
            "node survives (indexed as far as possible)"
        );
        assert!(
            out.problems
                .iter()
                .any(|p| p.code == ProblemCode::RelationKind),
            "{:?}",
            out.problems
        );
    }

    #[test]
    fn role_only_on_involves() {
        let y = "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: x\n    relation: causes\n    role: minister\n---\n";
        let out = parse_node("t", "events/t.md", y);
        assert!(
            out.problems
                .iter()
                .any(|p| p.code == ProblemCode::Field && p.message.contains("role")),
            "{:?}",
            out.problems
        );

        let ok = "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: x\n    relation: involves\n    role: minister\n---\n";
        let out = parse_node("t", "events/t.md", ok);
        assert!(out.problems.is_empty(), "{:?}", out.problems);
    }

    #[test]
    fn clean_node_has_no_problems() {
        let y = "---\nkind: document\ntitle: D\nurl: https://x.example\nlinks:\n  - to: some-event\n    relation: supports\n---\n";
        let out = parse_node("d", "documents/d.md", y);
        assert!(out.problems.is_empty(), "{:?}", out.problems);
    }
}
