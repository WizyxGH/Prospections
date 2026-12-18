"""Shared text normalization helpers."""
import unicodedata


def fold_ascii(value: str) -> str:
    """Return lowercase ASCII text with accented characters folded."""
    return unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii").lower()
