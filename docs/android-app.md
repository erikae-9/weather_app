# Android-appen

Appen är webbplatsen (index.html, js/ …) inpackad med [Capacitor](https://capacitorjs.com).
Samma filer, så en ändring på webbplatsen kommer med i nästa app-bygge.

## Installera på telefonen

1. Öppna repots **Releases** på GitHub i telefonens webbläsare.
2. Ladda ned den senaste `eriks-vader-1.0.N.apk` och öppna den.
3. Första gången frågar Android om webbläsaren får installera okända appar: tillåt,
   installera, och stäng gärna av tillåtelsen igen efteråt.
4. Play Protect varnar troligen att appen är okänd och erbjuder att granska den. Det är
   normalt för appar som inte kommer från Play Butik.

Uppdateringar installeras ovanpå den gamla versionen, med inställningar och favoriter kvar.
[Obtainium](https://github.com/ImranR98/Obtainium) kan bevaka Releases och uppdatera åt dig.

## Widgetar

Håll fingret på hemskärmen → *Widgetar* → *Eriks Väder*. Fyra storlekar:

| Widget | Storlek | Visar |
|---|---|---|
| Väder | 4×2 | nu-läget och meteogram för närmaste dygnet |
| Nederbörd | 2×2 | när regn eller snö börjar eller slutar, och hur mycket |
| Imorgon | 2×2 | morgondagens väder, högsta/lägsta, nederbörd, byar, sol |
| Timmar | 4×1 | kommande timmar |

Widgetarna visar platsen och källan som senast var vald i appen (eller din position, se
nedan). De uppdateras med valt intervall (Android kan skjuta på det när telefonen vilar)
och direkt när appen byter plats. Ett tryck öppnar appen. Färg (mörk, grå, ljus) och
genomskinlighet (0–100 %, bara bakgrunden) väljs för varje sorts widget, eller alla
på en gång, under *Inställningar* i appen.

Så fungerar det: `widget/WidgetWorker.java` hämtar prognosen från met.no och SMHI,
och `widget/WidgetRenderer.java` kör webbplatsens egen ritkod (`js/native-widgets.js`,
som använder samma `js/meteogram.js` som widget.html) i Androids inbyggda
JavaScript-motor. Ut kommer en SVG-bild per widget, som ritas till en bild på
hemskärmen. Ritkoden går alltså att ändra och testa som vanlig webbkod
(`tests/native-widgets.test.js`).

JavaScript-motorn kommer med *Android System WebView*. Är den för gammal står det i
widgeten att den behöver uppdateras.

## Inställningar, position och notiser

Fliken *Inställningar* finns bara i appen.

- **Följ min position**: appen hämtar positionen när den öppnas och widgetarna visar
  vädret där du är. Platser du söker fram visas bara i appen, och ligger kvar tills du
  trycker på *Till min position* eller har haft appen stängd en stund. *Även när appen är stängd*
  låter widgetar och notiser flytta med dig; då vill Android att appen får använda platsen
  "hela tiden". Ortnamnet kommer från OpenStreetMap.
- **Nederbörd på väg**: var 15:e minut läses met.no:s radarprognos (nowcast) för platsen.
  Är det uppehåll och regn eller snö börjar inom en timme kommer en notis. Nästa notis
  först efter att det har varit uppehåll igen.
- **Morgonprognos**: ett larm vid vald tid (kan komma några minuter sent i viloläge).
- **Vädervarningar**: nya varningar från SMHI för platsen och favoriterna, och igen om
  nivån höjs.
- **Temperatur i statusfältet**: en tyst notis som visar temperaturen som symbol.

Notistexterna skrivs av `js/native-notices.js` (testas i `tests/native-notices.test.js`).



`.github/workflows/android.yml` körs vid varje ändring på main som rör appen:
tester → `npm run sync` (kopierar webbfilerna till `www/` och in i `android/`) →
`./gradlew assembleRelease` → en ny release med APK:n.

Varje bygge får versionsnumret från körningens nummer, så telefonen ser det som en uppdatering.

### Signeringsnyckeln

Releaserna signeras med samma nyckel varje gång, annars vägrar telefonen installera
uppdateringen. Nyckeln ligger i två hemligheter under
*Settings → Secrets and variables → Actions*:

- `ANDROID_KEYSTORE_BASE64` – nyckelfilen (`.jks`), base64-kodad
- `ANDROID_KEYSTORE_PASSWORD` – lösenordet

Spara en kopia av båda någon annanstans (t.ex. i en lösenordshanterare): GitHub visar inte
hemligheter igen. Utan hemligheterna byggs bara en osignerad kontroll och ingen release.

## Bygga lokalt

Kräver Node 24, JDK 21 och Android SDK (plattform 37).

```bash
npm install
npm run sync
cd android && ./gradlew assembleDebug
```
