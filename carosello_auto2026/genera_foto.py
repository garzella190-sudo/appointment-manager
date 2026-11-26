"""
GENERATORE DI IMMAGINI PER LE SLIDE — supporta più provider, chiavi da variabili d'ambiente.

Uso:
    python genera_foto.py --prompt "descrizione della scena" --out foto_01.jpg
    python genera_foto.py --prompt "..." --out foto_01.jpg --ratio 4:5 --provider gemini

Provider e chiave richiesta (basta UNA di queste variabili d'ambiente):
    GEMINI_API_KEY   → Google AI Studio (gemini-2.5-flash-image / imagen)   ← consigliato, ha free tier
    OPENAI_API_KEY   → OpenAI gpt-image-1
    HF_TOKEN         → Hugging Face (FLUX.1-schnell)
    (nessuna)        → Pollinations.ai: gratuito e senza chiave, ma instabile (spesso 402)

Variabili opzionali:
    GEMINI_IMAGE_MODEL  (default: gemini-2.5-flash-image)
    OPENAI_IMAGE_MODEL  (default: gpt-image-1)
    HF_IMAGE_MODEL      (default: black-forest-labs/FLUX.1-schnell)

Se un provider non è configurato o fallisce, si passa al successivo in automatico.
"""
import argparse
import base64
import json
import os
import sys
import urllib.parse
import urllib.request

RAPPORTI = {
    "4:5": (1080, 1350),   # Instagram feed
    "1:1": (1080, 1080),
    "9:16": (1080, 1920),  # storie / reel
    "16:9": (1920, 1080),
}


def _http(url, corpo=None, intestazioni=None):
    richiesta = urllib.request.Request(url, data=corpo, headers=intestazioni or {})
    with urllib.request.urlopen(richiesta, timeout=240) as risposta:
        return risposta.read(), risposta.headers.get("Content-Type", "")


def _json(url, oggetto, intestazioni=None):
    intestazioni = {"Content-Type": "application/json", **(intestazioni or {})}
    dati, _ = _http(url, json.dumps(oggetto).encode("utf-8"), intestazioni)
    return json.loads(dati)


# ── Google Gemini / Imagen ────────────────────────────────────────────────
def genera_gemini(prompt, larghezza, altezza):
    chiave = os.environ.get("GEMINI_API_KEY")
    if not chiave:
        raise RuntimeError("GEMINI_API_KEY non impostata")
    modello = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-2.5-flash-image")
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{modello}:generateContent?key={chiave}"
    )
    corpo = {
        "contents": [{"parts": [{"text": f"{prompt} (formato {larghezza}x{altezza})"}]}],
        "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
    }
    risposta = _json(url, corpo)
    for cand in risposta.get("candidates", []):
        for parte in cand.get("content", {}).get("parts", []):
            inline = parte.get("inlineData") or parte.get("inline_data")
            if inline and inline.get("data"):
                return base64.b64decode(inline["data"]), inline.get("mimeType", "image/png")
    dettaglio = json.dumps(risposta)[:300]
    raise RuntimeError(f"Gemini non ha restituito un'immagine: {dettaglio}")


# ── OpenAI ────────────────────────────────────────────────────────────────
def genera_openai(prompt, larghezza, altezza):
    chiave = os.environ.get("OPENAI_API_KEY")
    if not chiave:
        raise RuntimeError("OPENAI_API_KEY non impostata")
    modello = os.environ.get("OPENAI_IMAGE_MODEL", "gpt-image-1")
    # dimensioni ammesse: 1024x1024, 1024x1536, 1536x1024
    dimensione = "1024x1536" if altezza > larghezza else ("1536x1024" if larghezza > altezza else "1024x1024")
    risposta = _json(
        "https://api.openai.com/v1/images/generations",
        {"model": modello, "prompt": prompt, "size": dimensione, "n": 1},
        {"Authorization": f"Bearer {chiave}"},
    )
    dato = risposta.get("data", [{}])[0]
    if dato.get("b64_json"):
        return base64.b64decode(dato["b64_json"]), "image/png"
    if dato.get("url"):
        dati, tipo = _http(dato["url"])
        return dati, tipo or "image/png"
    raise RuntimeError(f"OpenAI non ha restituito un'immagine: {json.dumps(risposta)[:300]}")


# ── Hugging Face ──────────────────────────────────────────────────────────
def genera_huggingface(prompt, larghezza, altezza):
    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_API_KEY")
    if not token:
        raise RuntimeError("HF_TOKEN non impostata")
    modello = os.environ.get("HF_IMAGE_MODEL", "black-forest-labs/FLUX.1-schnell")
    url = f"https://router.huggingface.co/hf-inference/models/{modello}"
    intestazioni = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "image/png",
    }
    dati, tipo = _http(
        url,
        json.dumps({"inputs": prompt, "parameters": {"width": larghezza, "height": altezza}}).encode(),
        intestazioni,
    )
    if "json" in (tipo or ""):
        raise RuntimeError(f"Hugging Face ha risposto con un errore: {dati[:300]}")
    return dati, tipo or "image/png"


# ── Pollinations (gratuito, senza chiave, instabile) ──────────────────────
def genera_pollinations(prompt, larghezza, altezza):
    testo = urllib.parse.quote(prompt)
    url = (
        f"https://image.pollinations.ai/prompt/{testo}"
        f"?width={larghezza}&height={altezza}&nologo=true&model=flux&seed=1"
    )
    dati, tipo = _http(url)
    if not tipo.startswith("image"):
        raise RuntimeError(f"Pollinations ha risposto: {dati[:200]}")
    return dati, tipo


PROVIDER = {
    "gemini": genera_gemini,
    "openai": genera_openai,
    "huggingface": genera_huggingface,
    "pollinations": genera_pollinations,
}


def disponibili():
    """Provider utilizzabili adesso, nell'ordine di preferenza (qualità)."""
    ordine = []
    if os.environ.get("GEMINI_API_KEY"):
        ordine.append("gemini")
    if os.environ.get("OPENAI_API_KEY"):
        ordine.append("openai")
    if os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_API_KEY"):
        ordine.append("huggingface")
    ordine.append("pollinations")
    return ordine


def main():
    ap = argparse.ArgumentParser(description="Genera una foto per una slide")
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ratio", default="4:5", choices=list(RAPPORTI))
    ap.add_argument("--provider", default="auto", choices=["auto", *PROVIDER])
    args = ap.parse_args()

    larghezza, altezza = RAPPORTI[args.ratio]
    ordine = [args.provider] if args.provider != "auto" else disponibili()

    errori = []
    for nome in ordine:
        try:
            print(f"→ provo {nome}…")
            dati, tipo = PROVIDER[nome](args.prompt, larghezza, altezza)
            estensione = "png" if "png" in (tipo or "") else "jpg"
            percorso = args.out if args.out.lower().endswith((".png", ".jpg", ".jpeg")) else f"{args.out}.{estensione}"
            with open(percorso, "wb") as f:
                f.write(dati)
            with open(f"{percorso}.json", "w", encoding="utf-8") as f:
                json.dump({"provider": nome, "prompt": args.prompt, "ratio": args.ratio,
                           "richiesto": [larghezza, altezza], "tipo": tipo}, f, ensure_ascii=False, indent=2)
            print(f"✓ salvata con {nome}: {percorso} ({len(dati)//1024} KB)")
            return 0
        except Exception as errore:
            errori.append(f"{nome}: {errore}")
            print(f"  ✗ {nome} non ha funzionato ({errore})")

    print("\nNessun provider ha funzionato:")
    for e in errori:
        print("  -", e)
    print("\nPer usare un generatore affidabile imposta UNA di queste variabili e rilancia:")
    print("  $env:GEMINI_API_KEY  = '...'   (Google AI Studio → https://aistudio.google.com/apikey, free tier)")
    print("  $env:OPENAI_API_KEY  = '...'   (platform.openai.com → API keys)")
    print("  $env:HF_TOKEN        = '...'   (huggingface.co/settings/tokens)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
