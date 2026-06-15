use chronos_core::Problem;

/// Wire-serialisable error returned from every Tauri command.
///
/// Tauri v2 accepts `Result<T, E>` from commands when `E: serde::Serialize`;
/// no extra trait is required.
#[derive(Debug, serde::Serialize, specta::Type)]
#[serde(tag = "code", content = "data", rename_all = "snake_case")]
pub enum ApiError {
    Validation { problems: Vec<Problem> },
    NotFound { id: String },
    #[allow(dead_code)] // reserved for rename_node (M1)
    SlugConflict { id: String },
    NoVault,
    Io { message: String },
    Index { message: String },
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::Validation { problems } => {
                write!(f, "validation failed ({} problems)", problems.len())
            }
            ApiError::NotFound { id } => write!(f, "node '{id}' not found"),
            ApiError::SlugConflict { id } => write!(f, "slug '{id}' already exists"),
            ApiError::NoVault => write!(f, "no vault is open"),
            ApiError::Io { message } => write!(f, "io error: {message}"),
            ApiError::Index { message } => write!(f, "index error: {message}"),
        }
    }
}

impl std::error::Error for ApiError {}

impl From<std::io::Error> for ApiError {
    fn from(e: std::io::Error) -> Self {
        ApiError::Io { message: e.to_string() }
    }
}

impl From<chronos_index::IndexError> for ApiError {
    fn from(e: chronos_index::IndexError) -> Self {
        ApiError::Index { message: e.to_string() }
    }
}
