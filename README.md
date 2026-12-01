# Tokloops

Een muziekspeler voor op je gsm, met playlists, shuffle en herhalen. Je kunt titels en covers aanpassen. **Alles wordt op je gsm zelf bewaard**: er is geen account, geen server en geen Firebase nodig.

## Wat je kunt toevoegen

- **Eigen audio- of videobestanden** via "+ Upload". Ze worden volledig in de app op je gsm opgeslagen en spelen offline en met je scherm uit. Bij een video haalt de app het geluid eruit en bewaart **alleen dat, als mp3**: de video zelf wordt niet opgeslagen. Het **middelste frame** wordt automatisch de cover.
- **TikTok-links.** Kopieer een link in TikTok (Delen → Link kopiëren) en open Tokloops: de app stelt de link automatisch voor om toe te voegen. Titel, maker en thumbnail worden er automatisch bij gezet.
  - Een TikTok-link speelt af in de **officiële TikTok-speler** in de app, met je playlists, shuffle en herhalen. Daarvoor heb je internet nodig: de audio wordt niet gedownload.

## Bestanden

| Bestand | Doel |
|---|---|
| `index.html` | Interface |
| `style.css` | Opmaak (donker thema) |
| `app.js` | Alles: opslag op het toestel, speler, playlists, links |
| `vendor/lame.min.js` | MP3-encoder ([lamejs](https://github.com/zhuker/lamejs), LGPL-3.0) om geluid uit video's te bewaren |
| `sw.js` / `manifest.json` / `icons/` | Offline openen, installeren op je beginscherm, en "Delen naar Tokloops" |

## Online zetten (gratis, via GitHub Pages)

De app is een gewone statische website. Hij moet via **https** bereikbaar zijn, anders werken installeren en het klembord niet.

1. Ga op GitHub naar deze repo → **Settings → Pages**.
2. Kies bij *Build and deployment*: **Deploy from a branch**, branch **main** en map **/ (root)**. Klik op *Save*.
3. Na een minuut staat de app op `https://<gebruikersnaam>.github.io/Tokloops/`.

## Op je gsm zetten

**Android (Chrome):** open de link, tik op ⋮ en kies *App installeren* (of *Toevoegen aan startscherm*).

**iPhone (Safari):** open de link, tik op Delen en kies *Zet op beginscherm*.

## Links toevoegen

| Manier | Hoe |
|---|---|
| **Automatisch** | Kopieer een TikTok-link en ga terug naar Tokloops. Bovenaan verschijnt "TikTok-link gevonden" met *Toevoegen* of *Negeer*. De eerste keer vraagt je gsm toestemming om het klembord te lezen: kies *Toestaan*. |
| **Delen** (Android, geïnstalleerde app) | In TikTok: Delen → meer → **Tokloops**. |
| **Plak link** | Tik op "📋 Plak link". Op iPhone werkt het klembord alleen zo, omdat iOS lezen zonder tik niet toelaat. |

Een link die je negeert, wordt niet opnieuw voorgesteld. Een link die al in je bibliotheek staat ook niet.

## Gebruik

- **Bewerken:** met ✎ pas je de titel, artiest en cover aan. Bij een link staat daar ook "Open in TikTok".
- **Playlists:** "+ Playlist" maakt een nieuwe. In een playlist kun je nummers toevoegen, de volgorde wijzigen (↑ ↓), nummers eruit halen (✕), en de naam of cover aanpassen.
- **Speler:** shuffle, vorige, afspelen/pauzeren, volgende, en herhalen (alles of één nummer). Shuffle en herhalen worden onthouden.
- **Grote cover:** tik je een nummer aan, dan verschijnt de cover groot in het midden van het scherm. Met *Sluiten* ga je terug, en met een tik op de speler onderaan open je hem weer.
- **Fade bij herhalen:** staat herhalen aan (🔁 met 1, of 🔁 met één nummer in de lijst), dan fadet het nummer op het einde kort uit en bij elke herhaling weer in. De eerste keer begint het gewoon op vol volume.
- **TikTok-video:** speelt een link, dan zie je de video boven de speler. Met *Verbergen* of de knop *Video* klap je hem in en uit.

## Goed om te weten

- **Alles staat op één gsm.** Wis je de websitegegevens of de app, dan ben je je bibliotheek kwijt. Je vrienden hebben elk hun eigen bibliotheek op hun eigen gsm.
- **Eigen bestanden** werken offline en met het scherm uit. Op iPhone kan iOS de audio na een tijd stoppen. iPhone laat websites het volume niet regelen, dus **de fade werkt alleen op Android**.
- **Videobestanden** worden bij het uploaden omgezet naar mp3. Dat duurt een paar seconden per minuut video. Lukt het niet (bijvoorbeeld een video zonder geluid), dan wordt de video zelf bewaard.
- **TikTok-links** hebben internet nodig. Zonder internet worden ze grijs en overgeslagen. Op de achtergrond of met het scherm uit afspelen hangt af van de TikTok-speler en werkt meestal niet.
- Upload alleen audio en video waarvoor je de rechten hebt.

## Lokaal testen

```bash
npx serve .
```

Open daarna http://localhost:3000.
