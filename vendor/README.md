# Mitgelieferte Bibliotheken

- `noble.js`: Signaturen (BIP-340) und Schlüsselaustausch aus `@noble/curves` 1.9.7, MIT-Lizenz (`LICENSE-noble`). Der Browser selbst bietet die Kurve secp256k1 nicht an. Gebündelt mit esbuild 0.25.9 aus:

  ```js
  import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
  import { sha256 } from '@noble/hashes/sha2.js';
  import { hmac } from '@noble/hashes/hmac.js';
  import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
  export { schnorr, secp256k1, sha256, hmac, bytesToHex, hexToBytes, utf8ToBytes };
  ```

  `npx esbuild e.js --bundle --format=iife --global-name=noble --target=es2020`
- `qrcode.js`: `qrcode-generator` 1.4.4 von Kazuhiko Arase, MIT-Lizenz (`LICENSE-qrcode`), unverändert.
