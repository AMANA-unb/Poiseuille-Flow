# Poiseuille Studio

Aplicativo web para escoamento newtoniano, laminar, incompressível e plenamente desenvolvido em dutos retos de seção constante. Aceita uma seção paramétrica, desenhada ou importada como SVG; resolve a equação de Poisson na seção e calcula o número de Poiseuille, a perda de carga e o campo de velocidades. Não modela efeitos de entrada, transição ou turbulência.

## Executar

Com Node.js 24 e Bun:

```sh
bun install --frozen-lockfile
bun run dev
```

Abra a URL exibida pelo Vite. Para usar a biblioteca em nuvem, confira o modelo `.env.example` e configure o Firebase. Não versione credenciais.

## Verificar o solver

```sh
node scripts/validate-poiseuille.mjs      # resolução nominal fina 256
node scripts/validate-poiseuille.mjs 1024 # tabela do memorial
```

O teste roda o mesmo solver TypeScript do aplicativo, sem Firebase nem instalação de dependências. Compara cinco referências analíticas. O critério de regressão de 0,1% aplica-se a esses casos, não a qualquer geometria. O GCI estima o erro de malha; não certifica a precisão nem inclui a aproximação geométrica do contorno.

## Registro e uso

Veja o [memorial técnico público](MEMORIAL_DESCRITIVO_INPI.md). Publicar no GitHub não comprova registro nem concede uma licença de reutilização. Confirme titularidade e licença com os responsáveis antes do protocolo.
