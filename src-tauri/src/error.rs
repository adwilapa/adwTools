use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("File tidak ditemukan: {0}")]
    FileNotFound(String),

    #[error("Format file tidak didukung: {0}")]
    UnsupportedFormat(String),

    #[error("Gagal membaca/menulis file: {0}")]
    Io(#[from] std::io::Error),

    #[error("Gagal memproses gambar: {0}")]
    Image(#[from] image::ImageError),

    #[error("Gagal memproses PDF: {0}")]
    Pdf(#[from] lopdf::Error),

    #[error("{0}")]
    Message(String),
}

pub type AppResult<T> = Result<T, AppError>;

impl From<AppError> for String {
    fn from(err: AppError) -> Self {
        err.to_string()
    }
}
