import json
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "Usage: pdf_to_docx.py <input.pdf> <output.docx>"}))
        return 1

    input_pdf = Path(sys.argv[1])
    output_docx = Path(sys.argv[2])

    if not input_pdf.exists():
        print(json.dumps({"ok": False, "error": f"File tidak ditemukan: {input_pdf}"}))
        return 1

    try:
        import pymupdf
        from pdf2docx import Converter
    except ImportError as exc:
        print(json.dumps({
            "ok": False,
            "error": f"Modul Python belum terpasang ({exc}). Jalankan setup worker terlebih dahulu."
        }))
        return 2

    try:
        doc = pymupdf.open(str(input_pdf))
        page_count = len(doc)
        text_chars = 0
        for page in doc:
            text_chars += len(page.get_text("text").strip())
        doc.close()

        output_docx.parent.mkdir(parents=True, exist_ok=True)
        cv = Converter(str(input_pdf))
        cv.convert(str(output_docx))
        cv.close()

        print(json.dumps({
            "ok": True,
            "pageCount": page_count,
            "textChars": text_chars,
            "isLikelyScan": text_chars < 25 and page_count > 0,
            "outputPath": str(output_docx),
        }))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
