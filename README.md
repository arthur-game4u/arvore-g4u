# Árvore de Natal Game4U

Experiência web interativa para QR Code: árvore com enfeites clicáveis, cada um destaca a foto e a entrega especial de uma loja.

## Rodar localmente

```bash
cd arvore-natal-game4u
npm install
npm run dev
```

Abra o endereço que o Vite mostrar (geralmente `http://localhost:5173`).

## Publicar e QR Code

1. Faça o build: `npm run build`
2. Hospede a pasta `dist/` (Firebase Hosting, Vercel, Netlify, etc.)
3. Gere um QR Code apontando para a URL pública (qualquer gerador de QR gratuito)

## Personalizar lojas e fotos

Edite `src/data/stores.js`:

- `nx` / `ny`: posição do enfeite na árvore (0 a 1)
- `image`: caminho em `public/` (ex.: `/lojas/minha-loja.jpg`) ou URL
- textos: `name`, `title`, `description`, `tag`

Coloque as fotos reais em `public/lojas/`.

## Música

Opcional: `public/music/natal-instrumental.mp3`. Sem o arquivo, toca uma melodia leve sintetizada após o usuário iniciar a experiência.

## Funcionalidades

- Neve animada ao fundo
- Árvore com luzes, estrela e enfeites
- Efeito “bubble”: o cursor afasta suavemente os “galhos” (partículas de folhagem)
- Painel de produto (lateral no desktop, sheet no mobile)
- Música com botão liga/desliga