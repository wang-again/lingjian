<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.fr.md"><strong>Français</strong></a> ·
  <a href="../README.md#international-community">Autres langues</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">Téléchargements</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">Tickets</a> ·
  <a href="#contribute">Contribuer</a>
</p>

**Lingjian permet de rédiger des documents en local, de vérifier les sources et d’exporter des fichiers Word modifiables.** Vous pouvez y connecter le modèle d’IA de votre choix.

Nous aimerions développer Lingjian avec vous. Rejoignez-nous pour améliorer l’éditeur, traduire l’interface ou proposer des tests à partir d’exemples anonymisés.

[Aperçu](#preview) · [Démarrage rapide](#start) · [Prérequis](../package.json) · [Contribuer au projet](#contribute)

<a id="preview"></a>

## Aperçu

![Lingjian · Aperçu](assets/workspace.png)

<a id="start"></a>

## Démarrage rapide

Installez une version de Node.js compatible avec [package.json](../package.json), puis exécutez cette commande à la racine du projet.

```sh
npm run start:browser
```

Ouvrez [l’éditeur local](http://127.0.0.1:3210). L’interface est disponible en chinois et en anglais. Pour passer à l’anglais, sélectionnez **English** dans le menu **界面语言** de la barre latérale.

La rédaction et l’export au format Word fonctionnent sans IA. Si vous utilisez un modèle externe, son fournisseur peut recevoir le texte et les sources sélectionnées.

<a id="contribute"></a>

## Contribuer au projet

Utilisez des données fictives pour expliquer comment reproduire le problème et précisez le résultat attendu. Avant de proposer une modification, lancez ces vérifications.

```sh
npm run check
npm test
```

[Guide de contribution](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
