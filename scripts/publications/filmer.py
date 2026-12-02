"""
Filme les vidéos TikTok d'une semaine : chaque vidéo de <semaine>/sources/videos.html est rendue image par image
(Chromium, 30 images par seconde), puis encodée en MP4 (H.264, 1080 × 1920) dans <semaine>/videos/.

    python filmer.py <dossier de la semaine> [j1-pythagore ...]

Sans nom de vidéo, toutes les vidéos de la semaine. Sans <semaine>/voix-tiktok.json, la piste son est muette : le son
se choisit dans TikTok au moment de publier (sa bibliothèque est autorisée sur TikTok, une musique ajoutée ici ne le
serait pas forcément). Avec ce fichier, chaque scène est lue par une voix de synthèse (edge-tts) et s'allonge à la durée
de sa voix ; un son de TikTok peut encore s'ajouter en fond, volume bas.
Il faut Playwright, imageio-ffmpeg et edge-tts (le venv de video-facebook les a) : ..\\..\\video-facebook\\.venv\\Scripts\\python.exe
"""
import json
import subprocess
import sys
import time
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

if len(sys.argv) < 2 or not (Path(sys.argv[1]) / "sources" / "videos.html").exists():
    sys.exit("Usage : python filmer.py <dossier de la semaine> [noms de vidéos] (lancer d'abord node construire.mjs)")
SEMAINE = Path(sys.argv[1]).resolve()
CHOIX = set(sys.argv[2:])
PAGE = SEMAINE / "sources" / "videos.html"
SORTIE = SEMAINE / "videos"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
IPS = 30

# ---------------------------------------------------------------- voix (facultative)
# voix-tiktok.json : {"voix": "fr-FR-…Neural", "vitesse": "+8%", "videos": {"j1-cle": {"question": "…", "methode": "…"}}}
# Le texte de chaque scène est écrit à la main, formules comprises, comme il se dit (« A C au carré ») : une voix de
# synthèse lit mal les symboles. Les mp3 sont gardés dans sources/voix/ et ne sont refaits que si leur texte change.
VOIX = json.loads((SEMAINE / "voix-tiktok.json").read_text(encoding="utf-8")) if (SEMAINE / "voix-tiktok.json").exists() else None
ATTAQUE = 0.45   # la voix part quand la scène a fini d'entrer (0,4 s)
SOUFFLE = 0.55   # silence après la voix, avant le fondu de sortie (0,35 s)
# Les voix « Multilingual » d'edge-tts marquent près d'une seconde de pause après chaque point : on la ramène à environ
# 0,45 s (le silence de début et de fin part aussi). Mesuré le 02/12/2026 : −20 % de durée, sans phrase coupée.
PAUSES = "silenceremove=start_periods=1:start_threshold=-40dB:stop_periods=-1:stop_duration=0.3:stop_threshold=-40dB:stop_silence=0.15"


def duree_audio(chemin):
    r = subprocess.run([FFMPEG, "-i", str(chemin), "-f", "null", "-"], capture_output=True, text=True)
    h, m, s = [l for l in r.stderr.splitlines() if "time=" in l][-1].split("time=")[1].split()[0].split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def voix_scene(nom, scene, texte):
    """Le mp3 d'une scène et sa durée, refait seulement si le texte, la voix ou la vitesse ont changé."""
    import edge_tts
    dossier = SEMAINE / "sources" / "voix"
    dossier.mkdir(parents=True, exist_ok=True)
    mp3, fiche = dossier / f"{nom}-{scene}.mp3", dossier / f"{nom}-{scene}.json"
    signature = {"texte": texte, "voix": VOIX["voix"], "vitesse": VOIX.get("vitesse", "+0%"), "pauses": PAUSES}
    if mp3.exists() and fiche.exists() and json.loads(fiche.read_text(encoding="utf-8")).get("signature") == signature:
        return mp3, json.loads(fiche.read_text(encoding="utf-8"))["duree"]

    brut = dossier / f"{nom}-{scene}.brut.mp3"
    for essai in range(3):
        try:
            # save_sync tourne dans son propre fil : Playwright occupe déjà la boucle asyncio de celui-ci.
            edge_tts.Communicate(texte, VOIX["voix"], rate=signature["vitesse"]).save_sync(str(brut))
            break
        except Exception as e:  # le service coupe parfois : on réessaie
            if essai == 2:
                sys.exit(f"voix impossible pour {nom}/{scene} : {e}")
            time.sleep(2)
    subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(brut), "-af", PAUSES, "-b:a", "128k", str(mp3)], check=True)
    brut.unlink()
    duree = duree_audio(mp3)
    fiche.write_text(json.dumps({"signature": signature, "duree": duree}, ensure_ascii=False), encoding="utf-8")
    return mp3, duree


def caler_sur_la_voix(nom, scenes):
    """Allonge chaque scène pour que sa voix y tienne ; renvoie les nouvelles durées et les voix [(mp3, début)]."""
    textes = VOIX["videos"].get(nom)
    if not textes:
        sys.exit(f"voix-tiktok.json n'a pas de textes pour {nom}")
    inconnues = set(textes) - {s["id"] for s in scenes}
    if inconnues:
        sys.exit(f"voix-tiktok.json, {nom} : scènes inconnues {sorted(inconnues)} (scènes : {[s['id'] for s in scenes]})")
    durees, pistes, t = [], [], 0.0
    for k, s in enumerate(scenes):
        duree = s["duree"]
        if textes.get(s["id"], "").strip():
            mp3, d = voix_scene(nom, s["id"], textes[s["id"]])
            # « À toi » : la voix lit l'énoncé, puis le compte à rebours tourne en silence.
            besoin = ATTAQUE + d + (0.3 + s["compte"] + 0.35 if s.get("compte") else SOUFFLE)
            if k == len(scenes) - 1:
                besoin = ATTAQUE + d + 1.2   # la dernière scène ne s'efface pas : on la laisse un peu à l'écran
            duree = max(duree, besoin)
            pistes.append((mp3, t + ATTAQUE))
        durees.append(round(duree, 3))
        t += duree
    return durees, pistes


SORTIE.mkdir(exist_ok=True)
with sync_playwright() as p:
    navigateur = p.chromium.launch()
    onglet = navigateur.new_page(viewport={"width": 1080, "height": 1920}, device_scale_factor=1)
    onglet.goto(PAGE.as_uri())
    onglet.evaluate("window.pret")
    videos = onglet.evaluate("window.DATA.videos.map(v => v.nom)")
    faites, signalees = set(), []
    for i, nom in enumerate(videos):
        if CHOIX and nom not in CHOIX:
            # Vidéo non refaite cette fois : elle et sa couverture restent.
            faites.update({f"{nom}.mp4", f"{nom}.jpg"})
            continue
        debut = time.time()
        pistes = []
        if VOIX:
            scenes = onglet.evaluate(f"window.DATA.videos[{i}].scenes.map(s => ({{id: s.id, duree: s.duree, compte: s.compte || 0}}))")
            durees, pistes = caler_sur_la_voix(nom, scenes)
            onglet.evaluate("([i, d]) => window.DATA.videos[i].scenes.forEach((s, k) => { s.duree = d[k] })", [i, durees])
        infos = onglet.evaluate(f"choisir({i})")
        total = infos["total"]
        for s in infos["tailles"]:
            if s["deborde"] or s["taille"] < 34:
                signalees.append((nom, s))
        cible = SORTIE / f"{nom}.mp4"
        if pistes:
            # Chaque voix à l'instant de sa scène, mêlées sans baisser leur volume, puis portées à −16 LUFS (niveau
            # courant d'une voix sur téléphone : edge-tts sort vers −24 dB, qu'un son de TikTok en fond couvrirait).
            entrees = [a for mp3, _ in pistes for a in ("-i", str(mp3))]
            filtre = "".join(f"[{k + 1}:a]adelay={int(t * 1000)}:all=1[v{k}];" for k, (_, t) in enumerate(pistes))
            filtre += "".join(f"[v{k}]" for k in range(len(pistes)))
            filtre += (f"amix=inputs={len(pistes)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,"
                       "aformat=sample_rates=44100:channel_layouts=stereo,apad[son]")
            son = entrees + ["-filter_complex", filtre, "-map", "0:v", "-map", "[son]", "-b:a", "128k"]
        else:
            son = ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-map", "0:v", "-map", "1:a", "-b:a", "96k"]
        cmd = [
            FFMPEG, "-y", "-v", "error",
            "-f", "image2pipe", "-framerate", str(IPS), "-vcodec", "mjpeg", "-i", "-",
            *son,
            "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", str(IPS),
            "-profile:v", "high", "-movflags", "+faststart",
            "-c:a", "aac", "-shortest", "-t", f"{total:.3f}", str(cible),
        ]
        ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        n = int(round(total * IPS))
        derniere_cle, image, photos = None, None, 0
        for k in range(n):
            cle = onglet.evaluate(f"render({k / IPS:.4f})")
            # Une image identique à la précédente (texte immobile) n'est pas rephotographiée.
            if cle != derniere_cle:
                image = onglet.screenshot(type="jpeg", quality=93)
                derniere_cle, photos = cle, photos + 1
            ff.stdin.write(image)
        ff.stdin.close()
        if ff.wait() != 0:
            sys.exit(f"ffmpeg a échoué pour {nom}")
        faites.add(cible.name)
        print(f"{nom}.mp4 : {total:.1f} s{f', {len(pistes)} scènes lues' if pistes else ', muette'}, {photos} photos pour {n} images, "
              f"{time.time() - debut:.0f} s de rendu", flush=True)

        # Une image de la scène « À toi » sert d'aperçu (couverture possible dans TikTok), prise 3 s après son début,
        # quand toutes ses lignes sont arrivées (avant le 02/12/2026 : à 45 % de la vidéo, souvent pendant un fondu).
        apercu = SORTIE / f"{nom}.jpg"
        ids = [s["scene"] for s in infos["tailles"]]
        k = ids.index("a-toi") if "a-toi" in ids else 0
        onglet.evaluate(f"render(debuts[{k}] + Math.min(3, window.DATA.videos[{i}].scenes[{k}].duree / 2))")
        apercu.write_bytes(onglet.screenshot(type="jpeg", quality=85))
        faites.add(apercu.name)
        # Une planche de 10 images prises dans la vidéo, pour la regarder d'un coup d'œil (sources/, pas à publier).
        subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(cible), "-vf",
                        f"fps=10/{total:.2f},scale=360:-1,tile=5x2:padding=6:color=gray", "-frames:v", "1",
                        str(SEMAINE / "sources" / f"planche-{nom}.png")], check=True)
    navigateur.close()

obsoletes = [f for f in SORTIE.iterdir() if f.suffix in (".mp4", ".jpg") and f.name not in faites]
for f in obsoletes:
    f.unlink()
print(len(obsoletes), "fichiers obsolètes supprimés ; à surveiller :", signalees or "aucune",
      "\n  (à surveiller = une scène dont le texte descend sous 34 px ou déborde : la regarder dans la vidéo)")
