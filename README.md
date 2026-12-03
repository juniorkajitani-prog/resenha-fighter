# Resenha Fighter

Jogo de luta no navegador com 20 lutadores da resenha.

**Jogar:** https://juniorkajitani-prog.github.io/resenha-fighter/

- **Contra o computador**: três níveis (fácil, médio, difícil).
- **Online com um amigo**: um cria a sala e manda o código de 5 letras (ou o link); o outro entra com o código. A conexão é direta entre os dois navegadores (WebRTC via PeerJS), sem servidor pago.

## Regras da casa
- Todo mundo tem a mesma força, velocidade e alcance.
- Soco defendido não tira vida, só fôlego.
- Vida zerou, caiu: o juiz conta até 10. Para levantar, encha o termômetro clicando/tocando rápido. Cada queda pede mais toques (14, 23, 32, 41…), o termômetro esvazia mais rápido e o lutador volta com menos vida.
- Fatality: ao vencer por nocaute com Alexandre, Marciel, Rafa, Gustavo, Aline, Miza, Bruno, Maurão, Camarguinho, Alexandre Véio, Felipão, Maninho, Leo, Nicolas, Kaue ou Japa, aparece o botão FATALITY para a cena final.
- 3 rounds de 60 s. Sem nocaute, vence quem bateu mais.

## Controles
Teclado: A/D ou setas andam, J jab, K soco forte, L ou S (segurar) defesa, Esc pausa.  
Celular: setas à esquerda; defesa, jab e soco à direita. Jogue com o celular deitado.

## Estrutura
- `index.html`, `css/`, `fonts/` — telas e visual
- `js/sim.js` — regras da luta (60 quadros/s)
- `js/ai.js` — computador
- `js/net.js` — online por código (PeerJS)
- `js/main.js` — telas, desenho, juiz, sons e controles
- `assets/chars/<lutador>/` — spritesheet, dados e retratos de cada lutador
- `assets/ref/` — juiz
- `assets/banner.png`, `assets/og.png` — banner e imagem de compartilhamento

Site estático: publicado pelo GitHub Pages a partir da branch `main`.
