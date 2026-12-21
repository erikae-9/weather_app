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

Widgetarna visar platsen och källan som senast var vald i appen. De uppdateras ungefär
var 30:e minut (Android kan skjuta på det när telefonen vilar) och direkt när appen byter
plats. Ett tryck öppnar appen.

Så fungerar det: `widget/WidgetWorker.java` hämtar prognosen från met.no och SMHI,
och `widget/WidgetRenderer.java` kör webbplatsens egen ritkod (`js/native-widgets.js`,
som använder samma `js/meteogram.js` som widget.html) i Androids inbyggda
JavaScript-motor. Ut kommer en SVG-bild per widget, som ritas till en bild på
hemskärmen. Ritkoden går alltså att ändra och testa som vanlig webbkod
(`tests/native-widgets.test.js`).

JavaScript-motorn kommer med *Android System WebView*. Är den för gammal står det i
widgeten att den behöver uppdateras.

## Hur den byggs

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
