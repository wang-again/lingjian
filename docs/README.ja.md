<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.ja.md"><strong>日本語</strong></a> ·
  <a href="../README.md#international-community">その他の言語</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">ダウンロード</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">課題</a> ·
  <a href="#contribute">開発に参加</a>
</p>

**Lingjian（灵笺）は、手元のパソコンで文書を作成し、出典を確認して、編集可能な Word ファイルに書き出せるアプリです。** AI 機能にはお好きなモデルを接続できます。

ぜひ一緒に Lingjian を開発しましょう。エディターの改善、日本語への翻訳、サンプル文書を使った動作確認など、初めての方も歓迎します。

[画面プレビュー](#preview) · [クイックスタート](#start) · [動作環境](../package.json) · [開発に参加する](#contribute)

<a id="preview"></a>

## 画面プレビュー

![Lingjian · 画面プレビュー](assets/workspace.png)

<a id="start"></a>

## クイックスタート

[package.json](../package.json) に記載のバージョンに対応した Node.js を用意し、プロジェクトのルートで次のコマンドを実行します。

```sh
npm run start:browser
```

[ローカルの編集画面](http://127.0.0.1:3210)を開きます。画面は中国語と英語に対応しています。英語に切り替えるには、サイドバーの **界面语言** で **English** を選びます。

文書の作成と Word への書き出しには AI の設定は不要です。外部の AI モデルを使う場合は、本文や選択した資料が送信されることがあります。

<a id="contribute"></a>

## 開発に参加する

架空のデータを使って再現手順と期待する結果を説明してください。変更を送る前に、次のコマンドで確認します。

```sh
npm run check
npm test
```

[貢献ガイド](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
