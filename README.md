# Tokloops

Een kleine muziekspeler voor jou en twee vrienden: playlists, shuffle, titels en covers bewerken, Google-login, en installeerbaar op je beginscherm.

Audio wordt **alleen** afgespeeld uit bestanden die je zelf uploadt. Metadata (titels, covers, playlists) is gedeeld via Firestore.

## Bestanden

| Bestand | Doel |
|---|---|
| `index.html` | Interface |
| `style.css` | Opmaak (donker thema) |
| `app.js` | Logica: login, database, speler, playlists |
| `firebase-config.js` | Jouw Firebase-config (invullen) |
| `firestore.rules` | Toegang: alleen de drie e-mailadressen |
| `sw.js` / `manifest.json` | Offline werken en installeren op beginscherm |

## Setup (eenmalig, ±15 minuten)

1. **Project maken:** ga naar https://console.firebase.google.com → *Add project*.
2. **Google-login:** *Build → Authentication → Get started → Google* aanzetten en een support-e-mail kiezen.
3. **Database:** *Build → Firestore Database → Create database* (kies *production mode* en een Europese regio).
4. **Regels:** open *Firestore → Rules*, plak de inhoud van `firestore.rules` en vervang de drie e-mailadressen door de jouwe en die van je vrienden. Klik op *Publish*.
5. **Config:** *Project settings → Your apps → Web (</>)* → registreer de app en kopieer het `firebaseConfig`-blok naar `firebase-config.js`.
6. **Hosting:** installeer de Firebase CLI en deploy:

```bash
npm install -g firebase-tools
firebase login
cd /home/user/tunes
firebase init
```

Kies bij `init` **Hosting** (en optioneel Firestore). Gebruik als public directory `.`, kies **No** bij single-page app en **No** bij overschrijven van `index.html`. Daarna:

```bash
firebase deploy
```

7. **Authorized domain:** *Authentication → Settings → Authorized domains* bevat standaard je `*.web.app`-domein. Voeg eventueel je eigen domein toe. Voor lokaal testen staat `localhost` er al in.

## Op je gsm zetten

1. Open de Hosting-URL in **Chrome** (Android).
2. Menu (⋮) → *Toevoegen aan startscherm* / *App installeren*.
3. Start de app vanaf je beginscherm en log in met Google.

## Beperkingen

- **Audio staat per apparaat.** Metadata is gedeeld, maar de audiobestanden moeten elk apparaat zelf uploaden. Een nummer dat op een ander apparaat staat, wordt grijs getoond met "niet op dit apparaat".
- **Achtergrondafspelen** met het scherm uit werkt in de geïnstalleerde app op Android. Het is niet op elk apparaat gegarandeerd. Op iPhone is dat beperkter.
- **Iconen:** Android installeert het best met PNG-iconen van 192×192 en 512×512. Het huidige `icon.svg` werkt, maar voeg PNG's toe voor de beste ervaring.
- Upload alleen audio waarvoor je of je vrienden de rechten hebben.
