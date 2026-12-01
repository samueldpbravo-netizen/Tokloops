# Tokloops

Een kleine muziekspeler voor jou en twee vrienden: gedeelde playlists, shuffle en herhalen, titels en covers bewerken, inloggen met Google, en installeerbaar op je beginscherm.

Audio wordt **alleen** afgespeeld uit bestanden die je zelf uploadt. Titels, covers en playlists zijn gedeeld via Firestore.

## Bestanden

| Bestand | Doel |
|---|---|
| `index.html` | Interface |
| `style.css` | Opmaak (donker thema) |
| `app.js` | Logica: login, database, speler, playlists |
| `firebase-config.js` | **Jouw** Firebase-config (invullen) |
| `firestore.rules` | Toegang: alleen de drie e-mailadressen |
| `firebase.json` | Instellingen voor `firebase deploy` (hosting en regels) |
| `sw.js` / `manifest.json` / `icons/` | Offline werken en installeren op je beginscherm |

## Setup (eenmalig, ±15 minuten)

1. **Project maken:** ga naar https://console.firebase.google.com en kies *Add project*. Google Analytics is niet nodig.
2. **Google-login:** ga naar *Build → Authentication → Get started → Sign-in method → Google*, zet het aan en kies een support-e-mail.
3. **Database:** ga naar *Build → Firestore Database → Create database*. Kies *production mode* en een Europese locatie (bijvoorbeeld `eur3`).
4. **E-mailadressen:** vervang in `firestore.rules` de drie voorbeeldadressen door het jouwe en dat van je vrienden. Gebruik exact de Gmail-adressen waarmee jullie inloggen.
5. **Config:** ga naar *Project settings (tandwiel) → General → Your apps → Web (`</>`)*. Registreer de app en vink Firebase Hosting **niet** aan. Kopieer de waarden uit `firebaseConfig` naar `firebase-config.js`.
6. **Online zetten** (op een computer met Node.js, vanuit deze map):

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

```bash
firebase use --add
```

Kies je project en typ `default` als alias.

```bash
firebase deploy
```

Dit zet de site **en** de databaseregels in één keer online. Op het einde krijg je een link zoals `https://<project>.web.app`.

De domeinen `*.web.app` en `*.firebaseapp.com` zijn automatisch toegestaan voor Google-login. Gebruik je een eigen domein, voeg het dan toe onder *Authentication → Settings → Authorized domains*.

## Op je gsm zetten

**Android (Chrome):** open de link, tik op ⋮ en kies *Toevoegen aan startscherm* of *App installeren*.

**iPhone (Safari):** open de link, tik op Delen en kies *Zet op beginscherm*.

Open daarna de app vanaf je beginscherm en log in met Google.

## Gebruik

- **Uploaden:** met "+ Upload" kies je audiobestanden op je gsm. Ze worden in de app op die gsm bewaard, dus afspelen werkt zonder internet.
- **Bewerken:** met ✎ naast een nummer pas je titel, artiest en cover aan. Covers worden automatisch vierkant gemaakt.
- **Playlists:** "+ Playlist" maakt een nieuwe. In een playlist kun je nummers toevoegen (+ Nummers), de volgorde aanpassen (↑ ↓), nummers eruit halen (✕), en de naam of cover wijzigen.
- **Speler:** shuffle, vorige, afspelen/pauzeren, volgende, en herhalen (alles of één nummer).
- **Vergrendelscherm:** de speler verschijnt op je vergrendelscherm en in je meldingen, en speelt door met het scherm uit.

## Beperkingen

- **Audio staat per apparaat.** Je vrienden zien jouw nummers in de lijst, maar grijs met "niet op dit apparaat", tot ze dat bestand op hun eigen gsm uploaden. Audio delen tussen gsm's kan met Firebase Storage, maar dat vraagt het betaalde Blaze-abonnement.
- **Afspelen met het scherm uit** werkt het best in de geïnstalleerde app op Android. Op iPhone is dat minder betrouwbaar: iOS kan de audio na een tijd stoppen.
- Wie inlogt zonder op de lijst in `firestore.rules` te staan, krijgt de melding "Geen toegang" en wordt weer uitgelogd.
- Upload alleen audio waarvoor jij of je vrienden de rechten hebben.

## Lokaal testen

```bash
npx serve .
```

Open daarna http://localhost:3000. `localhost` is standaard toegestaan voor Google-login.
