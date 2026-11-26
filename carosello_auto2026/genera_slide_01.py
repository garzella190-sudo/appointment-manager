"""
COPERTINA — "Auto nuove 2026: 4 tecnologie ora obbligatorie per legge"

Grafica disegnata da zero (nessuna foto): tramonto costiero stile Miami, auto
sportiva blu elettrico con i sensori evidenziati (ciano/arancione), blocco testo
in basso su asfalto scuro.

Uscita: 1080x1350 (formato Instagram 4:5), disegnata a 2x e rimpicciolita per
avere bordi e caratteri puliti.
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math

W, H = 1080, 1350
S = 2                       # supersampling
w, h = W * S, H * S

FONT = r"C:\Windows\Fonts"
F_BLACK = f"{FONT}\\seguibl.ttf"    # Segoe UI Black — titoli
F_BOLD = f"{FONT}\\segoeuib.ttf"    # Segoe UI Bold
F_REG = f"{FONT}\\segoeui.ttf"      # Segoe UI Regular
F_LIGHT = f"{FONT}\\segoeuisl.ttf"  # Segoe UI Semilight

# ── palette ────────────────────────────────────────────────────────────────
NOTTE = (7, 13, 26)
NOTTE_2 = (12, 26, 48)
BLU = (26, 104, 245)
BLU_SCURO = (10, 48, 128)
BLU_CHIARO = (120, 190, 255)
CIANO = (34, 211, 238)
ARANCIO = (255, 138, 61)
AMBRA = (255, 176, 64)
ORO = (255, 206, 140)
BIANCO = (255, 255, 255)
GRIGIO = (196, 206, 222)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def banda_gradiente(draw, y0, y1, stops, x0=0, x1=None):
    """Riempie una fascia verticale interpolando i colori di `stops`."""
    x1 = w if x1 is None else x1
    n = max(1, y1 - y0)
    for i in range(n):
        t = i / (n - 1) if n > 1 else 0
        col = stops[-1][1]
        for j in range(len(stops) - 1):
            p0, c0 = stops[j]
            p1, c1 = stops[j + 1]
            if p0 <= t <= p1:
                k = (t - p0) / (p1 - p0) if p1 > p0 else 0
                col = lerp(c0, c1, k)
                break
        draw.line([(x0, y0 + i), (x1, y0 + i)], fill=col)


def strato_alone(img, centro, raggio, colore, forza=210, passi=48):
    """Bagliore morbido (additivo) usato per sole, fari, sensori."""
    if max(raggio, 1) < 2:
        return
    col = tuple(colore) if len(colore) == 4 else tuple(colore) + (255,)
    maschera = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(maschera)
    for i in range(passi, 0, -1):
        r = raggio * i / passi
        alpha = int(forza * (1 - i / passi) ** 2.2)
        d.ellipse([centro[0] - r, centro[1] - r, centro[0] + r, centro[1] + r], fill=alpha)
    maschera = maschera.filter(ImageFilter.GaussianBlur(max(1.0, raggio * 0.05)))
    tinta = Image.new("RGBA", (w, h), col)
    img.alpha_composite(Image.composite(tinta, Image.new("RGBA", (w, h), (0, 0, 0, 0)), maschera))


def testo_tracciato(draw, xy, testo, font, colore, spaziatura=0):
    """Testo con spaziatura tra le lettere (per badge e kicker)."""
    x, y = xy
    for ch in testo:
        draw.text((x, y), ch, font=font, fill=colore)
        x += draw.textlength(ch, font=font) + spaziatura
    return x


def larghezza_tracciata(draw, testo, font, spaziatura=0):
    return sum(draw.textlength(c, font=font) for c in testo) + spaziatura * (len(testo) - 1)


def a_capo(draw, testo, font, larghezza_max):
    parole, righe, corrente = testo.split(), [], ""
    for p in parole:
        prova = (corrente + " " + p).strip()
        if draw.textlength(prova, font=font) <= larghezza_max:
            corrente = prova
        else:
            if corrente:
                righe.append(corrente)
            corrente = p
    if corrente:
        righe.append(corrente)
    return righe


# ── tela ───────────────────────────────────────────────────────────────────
img = Image.new("RGBA", (w, h), NOTTE)
d = ImageDraw.Draw(img)

orizzonte = int(h * 0.395)
spiaggia = int(h * 0.470)
strada = int(h * 0.500)

# cielo: notte in alto → viola → oro all'orizzonte (tramonto caldo)
banda_gradiente(d, 0, orizzonte, [
    (0.00, (8, 16, 34)),
    (0.30, (18, 38, 74)),
    (0.58, (74, 66, 116)),
    (0.80, (206, 120, 96)),
    (0.94, (255, 186, 118)),
    (1.00, (255, 214, 156)),
])

# sole basso a destra + bagliore caldo
sole = (int(w * 0.735), orizzonte - int(h * 0.015))
strato_alone(img, sole, int(h * 0.42), ORO, forza=150)
d = ImageDraw.Draw(img)
d.ellipse([sole[0] - int(h * 0.030), sole[1] - int(h * 0.030),
           sole[0] + int(h * 0.030), sole[1] + int(h * 0.030)], fill=(255, 238, 205))

# mare
banda_gradiente(d, orizzonte, spiaggia, [
    (0.00, (108, 128, 158)),
    (0.25, (46, 92, 132)),
    (0.70, (18, 54, 92)),
    (1.00, (12, 36, 68)),
])
# scintillii sull'acqua sotto il sole
from random import Random
rnd = Random(7)
for _ in range(260):
    y = rnd.randint(orizzonte, spiaggia - 2)
    spread = (y - orizzonte) / max(1, spiaggia - orizzonte)
    x = int(sole[0] + rnd.gauss(0, 60 + 150 * spread))
    if 0 <= x < w:
        lung = rnd.randint(6, 26)
        alpha_tinta = int(90 * (1 - spread) + 25)
        d.line([(x, y), (x + lung, y)], fill=(255, 226, 180, alpha_tinta))

# spiaggia chiara
banda_gradiente(d, spiaggia, strada, [
    (0.00, (250, 214, 168)),
    (1.00, (214, 172, 130)),
])

# asfalto in primo piano (prospettiva: più chiaro verso l'orizzonte)
banda_gradiente(d, strada, h, [
    (0.00, (58, 62, 74)),
    (0.22, (34, 38, 48)),
    (0.55, (18, 21, 29)),
    (1.00, (9, 11, 17)),
])

# linee di mezzeria: convergono verso il centro e si fermano PRIMA del blocco testo
centro_x = w // 2
limite_mezzeria = int(h * 0.575)
for i in range(7):
    t0 = i / 7
    t1 = (i + 0.55) / 7
    y0 = int(strada + (h - strada) * (t0 ** 1.9))
    y1 = min(limite_mezzeria, int(strada + (h - strada) * (t1 ** 1.9)))
    if y1 <= y0:
        continue
    sp0 = 2 + 14 * (t0 ** 1.6)
    sp1 = 2 + 14 * (t1 ** 1.6)
    d.polygon([(centro_x - sp0, y0), (centro_x + sp0, y0),
               (centro_x + sp1, y1), (centro_x - sp1, y1)], fill=(196, 180, 146))


# ── palme in controluce ────────────────────────────────────────────────────
def palma(base_x, base_y, altezza, inclinazione, colore):
    cima_x = base_x + inclinazione
    cima_y = base_y - altezza
    # tronco leggermente curvo
    punti = []
    for i in range(21):
        t = i / 20
        x = base_x + (cima_x - base_x) * t + math.sin(t * math.pi) * inclinazione * 0.18
        y = base_y - altezza * t
        sp = (1 - t) * altezza * 0.035 + altezza * 0.012
        punti.append((x, y, sp))
    for i in range(len(punti) - 1):
        x0, y0, s0 = punti[i]
        x1, y1, s1 = punti[i + 1]
        d.polygon([(x0 - s0, y0), (x0 + s0, y0), (x1 + s1, y1), (x1 - s1, y1)], fill=colore)
    # fronde
    for ang in (-155, -122, -90, -58, -25, 5, 150):
        rad = math.radians(ang)
        lung = altezza * 0.42
        foglia = []
        for k in range(16):
            t = k / 15
            fx = cima_x + math.cos(rad) * lung * t
            fy = cima_y + math.sin(rad) * lung * t * 0.55 + (t ** 2) * lung * 0.42
            sp = (1 - t) * altezza * 0.014 + 1
            foglia.append((fx, fy, sp))
        for i in range(len(foglia) - 1):
            x0, y0, s0 = foglia[i]
            x1, y1, s1 = foglia[i + 1]
            d.polygon([(x0 - s0, y0), (x0 + s0, y0), (x1 + s1, y1), (x1 - s1, y1)], fill=colore)


palma(int(w * 0.070), spiaggia + int(h * 0.012), int(h * 0.30), int(w * 0.030), (14, 20, 32))
palma(int(w * 0.020), spiaggia + int(h * 0.014), int(h * 0.23), int(w * 0.022), (11, 16, 26))
palma(int(w * 0.945), spiaggia + int(h * 0.010), int(h * 0.26), -int(w * 0.026), (13, 18, 30))


# ── auto sportiva blu elettrico (vista laterale) ───────────────────────────
def disegna_auto(cx, base_y, larghezza, altezza):
    """Auto stilizzata: ruote a terra e passaruota ricavati nella carrozzeria."""
    global d
    x0 = cx - larghezza // 2
    y_top = base_y - altezza

    def P(fx, fy):
        return (x0 + larghezza * fx, y_top + altezza * fy)

    rx_ruota = larghezza * 0.082
    ry_ruota = altezza * 0.175
    # il pneumatico tocca terra: centro a un raggio dal suolo
    cy_ruota = base_y - ry_ruota

    # ombra morbida sotto l'auto
    ombra = Image.new("L", (w, h), 0)
    do = ImageDraw.Draw(ombra)
    do.ellipse([x0 + larghezza * 0.02, base_y - altezza * 0.055,
                x0 + larghezza * 0.98, base_y + altezza * 0.030], fill=200)
    ombra = ombra.filter(ImageFilter.GaussianBlur(max(2, altezza * 0.045)))
    img.alpha_composite(Image.composite(Image.new("RGBA", (w, h), (3, 5, 9, 255)),
                                        Image.new("RGBA", (w, h), (0, 0, 0, 0)), ombra))

    # RUOTE (disegnate prima: la carrozzeria coprirà la metà superiore)
    for fx in (0.255, 0.755):
        cxx = x0 + larghezza * fx
        d.ellipse([cxx - rx_ruota, cy_ruota - ry_ruota, cxx + rx_ruota, cy_ruota + ry_ruota],
                  fill=(9, 11, 17))
        d.ellipse([cxx - rx_ruota * 0.56, cy_ruota - ry_ruota * 0.56,
                   cxx + rx_ruota * 0.56, cy_ruota + ry_ruota * 0.56], fill=(56, 68, 90))
        d.ellipse([cxx - rx_ruota * 0.22, cy_ruota - ry_ruota * 0.22,
                   cxx + rx_ruota * 0.22, cy_ruota + ry_ruota * 0.22], fill=(138, 158, 186))

    # CARROZZERIA su un livello a parte, così i passaruota sono veri buchi
    livello = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dc = ImageDraw.Draw(livello)

    corpo = [
        P(0.018, 0.855), P(0.010, 0.640), P(0.045, 0.500), P(0.115, 0.420),
        P(0.215, 0.372), P(0.300, 0.190), P(0.395, 0.122), P(0.520, 0.106),
        P(0.640, 0.152), P(0.735, 0.218), P(0.865, 0.292), P(0.955, 0.378),
        P(0.986, 0.505), P(0.988, 0.660), P(0.962, 0.800), P(0.900, 0.855),
        P(0.760, 0.862), P(0.560, 0.862), P(0.380, 0.862), P(0.220, 0.860),
        P(0.110, 0.858), P(0.045, 0.856),
    ]
    dc.polygon(corpo, fill=BLU + (255,))
    # fiancata più scura nella parte bassa
    dc.polygon([P(0.018, 0.855), P(0.045, 0.720), P(0.955, 0.700), P(0.988, 0.660),
                P(0.962, 0.800), P(0.900, 0.855), P(0.110, 0.858), P(0.045, 0.856)],
               fill=(16, 62, 160, 255))

    # PASSARUOTA: si "bucano" i due archi
    for fx in (0.255, 0.755):
        cxx = x0 + larghezza * fx
        ax = rx_ruota * 1.20
        ay = ry_ruota * 1.22
        dc.ellipse([cxx - ax, cy_ruota - ay, cxx + ax, cy_ruota + ay], fill=(0, 0, 0, 0))

    img.alpha_composite(livello)
    d = ImageDraw.Draw(img)

    # riflesso chiaro sul cofano/tetto
    d.line([P(0.235, 0.360), P(0.305, 0.196), P(0.520, 0.118), P(0.640, 0.160)],
           fill=BLU_CHIARO, width=int(max(2, altezza * 0.012)), joint="curve")

    # abitacolo (vetri)
    d.polygon([P(0.315, 0.222), P(0.405, 0.156), P(0.615, 0.156), P(0.700, 0.250)],
              fill=(12, 26, 46))
    d.polygon([P(0.330, 0.252), P(0.412, 0.196), P(0.598, 0.196), P(0.670, 0.262)],
              fill=(24, 66, 112))
    # parabrezza percorso dalla luce del sensore (dentro il vetro, senza archi sul tetto)
    d.line([P(0.324, 0.250), P(0.408, 0.198)], fill=CIANO + (185,),
           width=int(max(2, altezza * 0.010)))

    # piega della fiancata, alta: non attraversa le ruote
    d.line([P(0.090, 0.500), P(0.880, 0.470)], fill=(70, 140, 235, 190),
           width=int(max(2, altezza * 0.008)))

    # fari
    d.rounded_rectangle([*P(0.010, 0.560), *P(0.078, 0.626)],
                        radius=int(altezza * 0.02), fill=(186, 242, 255))
    d.rounded_rectangle([*P(0.928, 0.520), *P(0.986, 0.576)],
                        radius=int(altezza * 0.02), fill=(255, 122, 72))

    # specchietto
    d.rounded_rectangle([*P(0.300, 0.262), *P(0.346, 0.308)],
                        radius=int(altezza * 0.02), fill=(18, 70, 170))

    return x0, y_top


larghezza_auto = int(w * 0.66)
altezza_auto = int(h * 0.132)
base_auto = int(h * 0.600)
cx_auto = int(w * 0.50)
x0a, ytopa = disegna_auto(cx_auto, base_auto, larghezza_auto, altezza_auto)
d = ImageDraw.Draw(img)


# ── sensori: linee pulite ciano e arancione ────────────────────────────────
def arco_glow(centro, raggi, colore, inizio, fine, spessore):
    for raggio in raggi:
        d.arc([centro[0] - raggio, centro[1] - raggio, centro[0] + raggio, centro[1] + raggio],
              inizio, fine, fill=colore, width=spessore)
    strato_alone(img, centro, int(max(raggi) * 1.10), colore, forza=80)


# fronte: tre archi ciano che "vedono" davanti all'auto
fronte = (x0a + larghezza_auto * 0.02, base_auto - altezza_auto * 0.40)
arco_glow(fronte, [int(altezza_auto * 0.36), int(altezza_auto * 0.56), int(altezza_auto * 0.76)],
          CIANO + (225,), 122, 238, max(3, int(altezza_auto * 0.024)))
# retro: archi arancioni
retro = (x0a + larghezza_auto * 0.99, base_auto - altezza_auto * 0.40)
arco_glow(retro, [int(altezza_auto * 0.30), int(altezza_auto * 0.48)],
          ARANCIO + (215,), 302, 58, max(3, int(altezza_auto * 0.022)))
# fiancate: impulsi laterali corti
for k, fy in enumerate((0.38, 0.50)):
    lato = int(altezza_auto * (0.34 + 0.16 * k))
    d.line([(x0a - lato, base_auto - altezza_auto * fy), (x0a - 6, base_auto - altezza_auto * fy)],
           fill=CIANO + (200,), width=max(2, int(altezza_auto * 0.018)))
    d.line([(x0a + larghezza_auto + 6, base_auto - altezza_auto * fy),
            (x0a + larghezza_auto + lato, base_auto - altezza_auto * fy)],
           fill=ARANCIO + (185,), width=max(2, int(altezza_auto * 0.018)))
# parabrezza: scansione ciano già disegnata dentro il vetro
d = ImageDraw.Draw(img)


# ── velo scuro in basso per il testo ───────────────────────────────────────
velo = Image.new("RGBA", (w, h), (0, 0, 0, 0))
dv = ImageDraw.Draw(velo)
inizio_velo = int(h * 0.520)
for i in range(h - inizio_velo):
    t = i / (h - inizio_velo)
    alpha = int(250 * (t ** 1.15))
    dv.line([(0, inizio_velo + i), (w, inizio_velo + i)], fill=(5, 8, 15, alpha))
img.alpha_composite(velo)
d = ImageDraw.Draw(img)

# vignettatura laterale per concentrare lo sguardo
vignetta = Image.new("L", (w, h), 0)
dvig = ImageDraw.Draw(vignetta)
for i in range(60):
    t = i / 59
    dvig.rectangle([-w * 0.10 + w * 0.10 * t, -h * 0.05,
                    w + w * 0.10 - w * 0.10 * t, h + h * 0.05], outline=int(70 * (1 - t)))
img.alpha_composite(Image.composite(Image.new("RGBA", (w, h), (0, 0, 0, 46)),
                                    Image.new("RGBA", (w, h), (0, 0, 0, 0)), vignetta))
d = ImageDraw.Draw(img)


# ── tipografia ─────────────────────────────────────────────────────────────
def px(v):
    return int(v * S)


f_badge = ImageFont.truetype(F_BOLD, px(21))
f_kicker = ImageFont.truetype(F_BLACK, px(50))
f_titolo = ImageFont.truetype(F_BLACK, px(78))
f_sotto = ImageFont.truetype(F_REG, px(28))
f_footer = ImageFont.truetype(F_BOLD, px(22))

margine = px(76)
larghezza_utile = w - margine * 2

# badge in alto: NEWS & TECNOLOGIA AUTO
testo_badge = "NEWS & TECNOLOGIA AUTO"
sp_badge = px(3.6)
larg_badge = larghezza_tracciata(d, testo_badge, f_badge, sp_badge)
pad_x, pad_y = px(24), px(15)
badge_h = px(21) + pad_y * 2
bx0 = (w - (larg_badge + pad_x * 2)) / 2
by0 = px(58)
d.rounded_rectangle([bx0, by0, bx0 + larg_badge + pad_x * 2, by0 + badge_h],
                    radius=badge_h / 2, fill=(10, 18, 34, 210),
                    outline=CIANO + (170,), width=max(2, int(1.6 * S)))
testo_tracciato(d, (bx0 + pad_x, by0 + pad_y - px(1)), testo_badge, f_badge, CIANO, sp_badge)

# ── blocco testi (misure calcolate così niente si sovrappone) ──────────────
y = int(h * 0.620)
d.text((margine, y), "Auto nuove 2026:", font=f_kicker, fill=GRIGIO)
y += px(66)

righe_titolo = [("4 tecnologie ora", BIANCO), ("obbligatorie", AMBRA), ("per legge", BIANCO)]
for testo, colore in righe_titolo:
    d.text((margine, y), testo, font=f_titolo, fill=colore)
    y += px(84)

y += px(24)
sottotitolo = "Cosa monta di serie chi immatricola un'auto oggi (e cosa cambia su strada)."
for riga in a_capo(d, sottotitolo, f_sotto, larghezza_utile):
    d.text((margine, y), riga, font=f_sotto, fill=GRIGIO)
    y += px(37)

# footer
y_footer = h - px(66)
d.line([(margine, y_footer - px(24)), (w - margine, y_footer - px(24))],
       fill=(255, 255, 255, 48), width=max(2, int(1.2 * S)))
d.text((margine, y_footer), "@metodostrada", font=f_footer, fill=CIANO)
larg = d.textlength("@metodostrada", font=f_footer)
d.text((margine + larg + px(10), y_footer), "•", font=f_footer, fill=(255, 255, 255, 120))
d.text((margine + larg + px(28), y_footer), "Guida consapevolmente",
       font=ImageFont.truetype(F_LIGHT, px(22)), fill=GRIGIO)


# ── uscita ─────────────────────────────────────────────────────────────────
finale = img.convert("RGB").resize((W, H), Image.LANCZOS)
finale = finale.filter(ImageFilter.UnsharpMask(radius=1.4, percent=52, threshold=3))
finale.save("carosello_auto2026/slide_01_copertina.png", "PNG")
print("salvata: carosello_auto2026/slide_01_copertina.png", finale.size)
