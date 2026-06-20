//! End-to-end: generate → write → index. Guards the M1 spike's data source.

use std::path::PathBuf;

use chronos_core::serialize_node;
use chronos_devtools::generator::{GenConfig, generate};

#[test]
fn generated_vault_indexes_with_dated_events_and_problems() {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in [
        "events",
        "documents",
        "entities",
        "concepts",
        "claims",
        "assets",
        ".vault",
    ] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();

    let plan = generate(&GenConfig {
        events: 300,
        bce: true,
        seed: 1,
    });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    for (rel, contents) in &plan.problem_files {
        std::fs::write(root.join(rel), contents).unwrap();
    }

    let vault = chronos_core::Vault::init(&root).unwrap();
    let mut index = chronos_index::Index::open_in_memory().unwrap();
    let report = index.full_build(&vault).unwrap();

    // 300 events all carry dates → all sortable.
    let page = index
        .list_nodes(
            Some(chronos_core::model::Kind::Event),
            &Default::default(),
            10_000,
            0,
        )
        .unwrap();
    let dated = page.items.iter().filter(|s| s.sort_key.is_some()).count();
    assert!(dated >= 300, "expected ≥300 dated events, got {dated}");

    // The deliberate problem files produced at least one recorded problem.
    let problems = index.list_problems().unwrap();
    assert!(
        !problems.is_empty(),
        "no problems recorded from broken files"
    );

    // Reindex report is non-trivial.
    assert!(report.indexed > 0);
}
