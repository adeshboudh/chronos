mod generator;
mod rng;

use std::fs;
use std::path::PathBuf;

use clap::{Parser, Subcommand};

use chronos_core::serialize_node;

use crate::generator::{generate, GenConfig};

#[derive(Parser)]
#[command(name = "chronos-devtools")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Generate a synthetic vault.
    Gen {
        /// Number of events to generate.
        #[arg(long, default_value_t = 5000)]
        events: usize,
        /// Include BCE (negative astronomical year) dates.
        #[arg(long, default_value_t = false)]
        bce: bool,
        /// Deterministic seed.
        #[arg(long, default_value_t = 1)]
        seed: u64,
        /// Output vault directory (created if missing).
        #[arg(long)]
        out: PathBuf,
    },
}

fn main() {
    let cli = Cli::parse();
    match cli.cmd {
        Cmd::Gen { events, bce, seed, out } => {
            let plan = generate(&GenConfig { events, bce, seed });
            write_vault(&out, &plan);
            println!(
                "wrote {} nodes + {} problem files to {}",
                plan.nodes.len(),
                plan.problem_files.len(),
                out.display()
            );
        }
    }
}

fn write_vault(root: &PathBuf, plan: &crate::generator::GenPlan) {
    // Vault skeleton.
    for dir in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        fs::create_dir_all(root.join(dir)).expect("create vault dir");
    }
    fs::write(
        root.join(".vault/config.yaml"),
        "schema_version: 1\n",
    )
    .expect("write config");

    // Valid nodes → kind dir / <id>.md via canonical serialization.
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        fs::write(root.join(rel), serialize_node(node)).expect("write node");
    }

    // Deliberately-broken files, written raw.
    for (rel, contents) in &plan.problem_files {
        fs::write(root.join(rel), contents).expect("write problem file");
    }
}
