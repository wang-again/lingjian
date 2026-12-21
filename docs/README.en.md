<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md"><strong>English</strong></a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="../README.md#international-community">More languages</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">Releases</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">Issues</a> ·
  <a href="#contribute">Contribute</a>
</p>

**Lingjian is an open-source document editor that runs on your computer.** Turn notes and source files into a draft, review edits one by one, check figures against the original text and export an editable Word document.

You can write without an account and connect a model of your choice for AI assistance. We’d love to build Lingjian with you. Help improve the editor, translate a label or share a small example that reproduces a formatting problem.

[Preview](#workspace-preview) · [Get started](#get-started) · [Try a review](#try-a-review) · [AI and local files](#ai-and-local-files) · [Development](#contribute)

## Workspace preview

![The Lingjian workspace](assets/workspace.png)

## Get started

Use a Node.js version supported by [package.json](../package.json). From the repository root, run the following command.

```sh
npm run start:browser
```

Open [the local workspace](http://127.0.0.1:3210). In the sidebar, choose **English** under **界面语言**. The interface supports Chinese and English. You can also choose English as the writing language in the model settings.

For the desktop version, close the browser server first. Both development modes use the same local `.data/` directory.

```sh
npm ci --include=dev
npm start
```

Windows x64 users can check [Releases](https://github.com/wang-again/lingjian/releases) for a portable build. Packaged builds store data in `%APPDATA%\Lingjian`. Back up your workspace before upgrading.

## Try a review

1. Create a document and type `Budget: 25000` on a line of its own. Attach a sample text file containing `Budget: 20000`.
2. Open **Project overview → Manage projects** and link the document to a project. Return to **Project overview → Shared fields**. Enter `Budget` under **Field** and `20000` under **Approved value**. Click **Save and compare**. The overview should flag `25000` for review. Check the source before editing the draft.
3. Use **Ctrl+H** to compare matches before replacing text. **Ctrl+K** opens command search. Named changes and AI edits can be reviewed in history. Some complex edits require a whole-version restore.
4. In the export dialog, review outstanding issues and choose a Word preset. Open the delivery bundle options to include an evidence workbook, a change log or an open-items list. Check these files for confidential text before sharing.

### AI and local files

To enable AI, enter a compatible API endpoint, model ID and any required key in model settings. Test the connection before using real documents. A writing request can send your prompt, document text, selected material, project fields and enabled sources to the configured provider. A remote provider may charge for requests.

The basic editor and Word export work independently. Editing existing Office files requires the optional [Office integration](../README.md#可选安装-office-工具). Word page previews require LibreOffice and the Python dependencies. PDF files inside a ZIP also require LibreOffice. Update the contents field in Word and inspect the final layout before sending.

Document backups include drafts and their sources, comments, review data and saved history. They exclude the file library and credentials. Use a full workspace backup when moving the complete installation.

## Contribute

A small, reproducible case makes a great first contribution. You could add a test for a merged table, improve a confusing label, help translate the interface, or build a writing skill for a workflow you know well.

1. [Find or open an issue](https://github.com/wang-again/lingjian/issues). Include the steps, the expected result and a small example with synthetic data.
2. Keep your change focused. Read the [contribution guide](../CONTRIBUTING.md) and [code of conduct](../CODE_OF_CONDUCT.md). The project focuses on local use.
3. Run the checks below. For interface changes, also run `npm run test:ui` with Electron installed. For Office changes, run `npm run test:office` with the integration configured. Mention any skipped tests.
4. [Open a pull request](https://github.com/wang-again/lingjian/pulls) with a short description and your test results.

```sh
npm run check
npm test
```

Keep API keys, workspace backups and private documents out of reports and commits. Please report security issues privately using [SECURITY.md](../SECURITY.md).

[MIT license](../LICENSE) · [Third-party notices](third-party.md)
