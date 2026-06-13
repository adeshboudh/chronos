use std::path::PathBuf;

use criterion::{criterion_group, criterion_main, Criterion};

use chronos_core::{days_from_epoch, serialize_node, Vault};
use chronos_devtools::generator::{generate, GenConfig};
use chronos_index::{Filters, Index, TimelineWindow};

fn build_vault(events: usize) -> (tempfile::TempDir, Index) {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();
    let plan = generate(&GenConfig { events, bce: true, seed: 1 });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    let vault = Vault::init(&root).unwrap();
    let mut index = Index::open_in_memory().unwrap();
    index.full_build(&vault).unwrap();
    (dir, index)
}

fn bench_window(c: &mut Criterion) {
    let (_d, index) = build_vault(5000);
    let win = TimelineWindow {
        start: days_from_epoch(1900, 1, 1),
        end: days_from_epoch(2000, 1, 1),
    };
    c.bench_function("query_timeline_5k_century_window", |b| {
        b.iter(|| index.query_timeline(win, &Filters::default(), 20_000).unwrap());
    });
}

fn bench_reindex(c: &mut Criterion) {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();
    let plan = generate(&GenConfig { events: 10_000, bce: true, seed: 1 });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    let vault = Vault::init(&root).unwrap();
    c.bench_function("full_build_10k", |b| {
        b.iter(|| {
            let mut index = Index::open_in_memory().unwrap();
            index.full_build(&vault).unwrap();
        });
    });
}

criterion_group!(benches, bench_window, bench_reindex);
criterion_main!(benches);
