"""
COMPOSITORE DI SLIDE — mette testi e grafica sopra una FOTO generata.

Serve ad avere tutte le slide dello stesso carosello coerenti: stessa impaginazione,
stessi font, stesso footer, numero di slide in alto a destra.

Esempio:
    python componi_slide.py --foto foto_01.jpg --out slide_01.png ^
        --badge "NEWS & TECNOLOGIA AUTO" ^
        --kicker "Auto nuove 2026:" ^
        --righe "4 tecnologie ora|*obbligatorie|per legge" ^
        --sottotitolo "Cosa monta di serie chi immatricola un'auto oggi (e cosa cambia su strada)." ^
        --numero "1/5"

Nelle `--righe` il carattere `|` separa le righe e un `*` iniziale rende quella riga
ambra (evidenziata). Il footer è fisso: @metodostrada • Guida consapevolmente.
"""
import argparse
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1350
S = 2
w, h = W * S, H * S

FONT = r"C:\Windows\Fonts"
F_BLACK = f"{FONT}\\seguibl.ttf"
F_BOLD = f"{FONT}\\segoeuib.ttf"
F_REG = f"{FONT}\\segoeui.ttf"
F_LIGHT = f"{FONT}\\segoeuisl.ttf"

CIANO = (34, 211, 238)
AMBRA = (255, 176, 64)
BIANCO = (255, 255, 255)
GRIGIO = (198, 208, 224)


def px(v):
    return int(v * S)


def a_capo(draw, testo, font, larghezza_max):
    righe, corrente = [], ""
    for parola in testo.split():
        prova = (corrente + " " + parola).strip()
        if draw.textlength(prova, font=font) <= larghezza_max:
            corrente = prova
        else:
            if corrente:
                righe.append(corrente)
            corrente = parola
    if corrente:
        righe.append(corrente)
    return righe


def testo_tracciato(draw, xy, testo, font, colore, spaziatura=0):
    x, y = xy
    for ch in testo:
        draw.text((x, y), ch, font=font, fill=colore)
        x += draw.textlength(ch, font=font) + spaziatura
    return x


def larghezza_tracciata(draw, testo, font, spaziatura=0):
    return sum(draw.textlength(c, font=font) for c in testo) + spaziatura * (len(testo) - 1)


def riempi_foto(percorso):
    """Ritaglia la foto per riempire 1080x1350 (senza deformarla)."""
    foto = Image.open(percorso).convert("RGB")
    scala = max(w / foto.width, h / foto.height)
    nuova = foto.resize((max(1, int(foto.width * scala) + 1), max(1, int(foto.height * scala) + 1)),
                        Image.LANCZOS)
    sinistra = (nuova.width - w) // 2
    alto = int((nuova.height - h) * 0.42)  # leggermente sopra il centro: tiene il soggetto
    return nuova.crop((sinistra, alto, sinistra + w, alto + h))


def componi(args):
    img = riempi_foto(args.foto).convert("RGBA")

    # leggera correzione: contrasto sulla foto e vignettatura calda ai bordi
    img = Image.blend(img, img.filter(ImageFilter.UnsharpMask(radius=2, percent=45, threshold=3)), 0.55)

    # velo scuro dal centro-basso: serve a far leggere i testi
    velo = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dv = ImageDraw.Draw(velo)
    inizio = int(h * 0.490)
    for i in range(h - inizio):
        t = i / (h - inizio)
        dv.line([(0, inizio + i), (w, inizio + i)], fill=(5, 8, 15, int(254 * (t ** 1.05))))
    img.alpha_composite(velo)

    # banda piena in fondo: copre le filigrane del generatore e ancora il footer
    base = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    db = ImageDraw.Draw(base)
    db.rectangle([0, int(h * 0.930), w, h], fill=(5, 8, 15, 236))
    img.alpha_composite(base)

    # vignettatura morbida sui lati
    vignetta = Image.new("L", (w, h), 0)
    dvig = ImageDraw.Draw(vignetta)
    passi = 70
    for i in range(passi):
        t = i / (passi - 1)
        margine = int(w * 0.12 * (1 - t))
        dvig.rectangle([margine, 0, w - margine, h], outline=int(58 * (1 - t) + 8))
    img.alpha_composite(Image.composite(Image.new("RGBA", (w, h), (2, 4, 8, 52)),
                                        Image.new("RGBA", (w, h), (0, 0, 0, 0)), vignetta))

    d = ImageDraw.Draw(img)
    margine = px(76)
    larghezza_utile = w - margine * 2

    # angoli "tecnologici" in ciano (richiamano i sensori)
    for (ax, ay, dx, dy) in ((margine, px(150), 1, 1), (w - margine, px(150), -1, 1)):
        d.line([(ax, ay), (ax + 34 * dx, ay)], fill=CIANO + (150,), width=max(2, int(1.4 * S)))
        d.line([(ax, ay), (ax, ay + 34 * dy)], fill=CIANO + (150,), width=max(2, int(1.4 * S)))

    # badge in alto
    f_badge = ImageFont.truetype(F_BOLD, px(21))
    sp_badge = px(3.6)
    larg_badge = larghezza_tracciata(d, args.badge, f_badge, sp_badge)
    pad_x, pad_y = px(24), px(15)
    badge_h = px(21) + pad_y * 2
    bx0 = (w - (larg_badge + pad_x * 2)) / 2
    by0 = px(58)
    d.rounded_rectangle([bx0, by0, bx0 + larg_badge + pad_x * 2, by0 + badge_h],
                        radius=badge_h / 2, fill=(10, 18, 34, 205),
                        outline=CIANO + (170,), width=max(2, int(1.6 * S)))
    testo_tracciato(d, (bx0 + pad_x, by0 + pad_y - px(1)), args.badge, f_badge, CIANO, sp_badge)

    # numero di slide, in alto a destra
    if args.numero:
        f_num = ImageFont.truetype(F_BOLD, px(19))
        d.text((w - margine, px(64)), args.numero, font=f_num, fill=(255, 255, 255, 150), anchor="ra")

    # blocco testi
    f_kicker = ImageFont.truetype(F_BLACK, px(50))
    f_titolo = ImageFont.truetype(F_BLACK, px(78))
    f_sotto = ImageFont.truetype(F_REG, px(28))

    y = int(h * 0.620)
    if args.kicker:
        d.text((margine, y), args.kicker, font=f_kicker, fill=GRIGIO)
        y += px(66)

    for riga in args.righe.split("|"):
        riga = riga.strip()
        if not riga:
            continue
        colore = AMBRA if riga.startswith("*") else BIANCO
        d.text((margine, y), riga.lstrip("*").strip(), font=f_titolo, fill=colore)
        y += px(84)

    if args.sottotitolo:
        y += px(20)
        for riga in a_capo(d, args.sottotitolo, f_sotto, larghezza_utile):
            d.text((margine, y), riga, font=f_sotto, fill=GRIGIO)
            y += px(37)

    # footer
    f_footer = ImageFont.truetype(F_BOLD, px(22))
    f_light = ImageFont.truetype(F_LIGHT, px(22))
    y_footer = h - px(66)
    d.line([(margine, y_footer - px(24)), (w - margine, y_footer - px(24))],
           fill=(255, 255, 255, 48), width=max(2, int(1.2 * S)))
    d.text((margine, y_footer), "@metodostrada", font=f_footer, fill=CIANO)
    larg = d.textlength("@metodostrada", font=f_footer)
    d.text((margine + larg + px(10), y_footer), "•", font=f_footer, fill=(255, 255, 255, 120))
    d.text((margine + larg + px(28), y_footer), "Guida consapevolmente", font=f_light, fill=GRIGIO)

    finale = img.convert("RGB").resize((W, H), Image.LANCZOS)
    finale = finale.filter(ImageFilter.UnsharpMask(radius=1.3, percent=48, threshold=3))
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    finale.save(args.out, "PNG")
    print(f"✓ slide salvata: {args.out} ({W}x{H})")
    return args.out


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Compone una slide sopra una foto")
    ap.add_argument("--foto", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--badge", default="NEWS & TECNOLOGIA AUTO")
    ap.add_argument("--kicker", default="")
    ap.add_argument("--righe", default="Titolo della slide")
    ap.add_argument("--sottotitolo", default="")
    ap.add_argument("--numero", default="")
    componi(ap.parse_args())
