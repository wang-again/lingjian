<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.de.md"><strong>Deutsch</strong></a> ·
  <a href="../README.md#international-community">Weitere Sprachen</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">Downloads</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">Tickets</a> ·
  <a href="#contribute">Mitmachen</a>
</p>

**Mit Lingjian kannst du lokal Texte schreiben, Quellen prüfen und bearbeitbare Word-Dokumente exportieren.** Für die KI-Funktionen kannst du ein eigenes Modell anbinden.

Wir möchten Lingjian gemeinsam mit dir weiterentwickeln. Hilf uns mit Übersetzungen, Tests für den Word-Export oder Verbesserungen am Editor.

[Vorschau](#preview) · [Schnellstart](#start) · [Voraussetzungen](../package.json) · [Mitentwickeln](#contribute)

<a id="preview"></a>

## Vorschau

![Lingjian · Vorschau](assets/workspace.png)

<a id="start"></a>

## Schnellstart

Installiere eine mit [package.json](../package.json) kompatible Version von Node.js. Führe im Hauptverzeichnis des Projekts folgenden Befehl aus.

```sh
npm run start:browser
```

Öffne den [lokalen Editor](http://127.0.0.1:3210). Die Oberfläche ist auf Chinesisch und Englisch verfügbar. Für Englisch wählst du in der Seitenleiste unter **界面语言** die Option **English**.

Du kannst ohne KI schreiben und Word-Dateien exportieren. Bei einem externen Modell können Text und ausgewählte Quellen an den Anbieter übermittelt werden.

<a id="contribute"></a>

## Mitentwickeln

Zeige anhand erfundener Daten, wie sich ein Problem reproduzieren lässt und welches Ergebnis du erwartet hast. Prüfe deine Änderungen vor dem Einreichen mit diesen Befehlen.

```sh
npm run check
npm test
```

[Leitfaden für Beiträge](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
