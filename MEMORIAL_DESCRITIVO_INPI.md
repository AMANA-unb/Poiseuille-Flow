# MEMORIAL DESCRITIVO TÉCNICO — REGISTRO DE PROGRAMA DE COMPUTADOR (INPI)

**Versão pública para revisão técnica. Não é o dossiê de protocolo.**
Este memorial acompanha o código-fonte do programa **Poiseuille Studio** para fins de **Registro de Programa de Computador (RPC)** junto ao **Instituto Nacional da Propriedade Industrial (INPI)**, nos termos da Lei nº 9.609/1998 e da Lei nº 9.610/1998.

---

## 1. Ficha Técnica para Preenchimento no Portal e-INPI

| Campo no Formulário e-INPI | Informação Sugerida |
| :--- | :--- |
| **Título do Programa** | Poiseuille Studio |
| **Versão** | 1.0.0 em package.json, revisão técnica local v3 |
| **Autores** | Confirmar os responsáveis pelas contribuições ao código. |
| **Titular** | Confirmar com o Nupitec/CDT se o desenvolvimento ocorreu no âmbito da UnB. Não presumir titularidade individual. |
| **E-mail do Titular** | [Preencher e-mail do titular no portal e-INPI] |
| **Data de Criação / Conclusão** | A confirmar com os autores, separadamente da data do depósito. |
| **Linguagens de Programação** | TypeScript, JavaScript, HTML5, CSS3 |
| **Campo de aplicação** | Confirmar na tabela oficial vigente. |
| **Tipo de programa** | Confirmar na tabela oficial vigente. |
| **Plataforma / Ambiente** | Aplicação Web multiplataforma (navegadores modernos com suporte a HTML5 Canvas e Web Workers) |
| **Algoritmo de Hash (INPI)** | Confirmar o algoritmo e o arquivo definitivo no fluxo institucional. SHA-512 é uma opção para identificar o pacote fechado. |

---

## 2. Finalidade e alcance

O Poiseuille Studio estima resistência ao escoamento e perda de carga em dutos retos, com seção constante e paredes imóveis. O modelo pressupõe fluido newtoniano incompressível, viscosidade uniforme, escoamento estacionário, laminar e plenamente desenvolvido, sem deslizamento. A classificação por Reynolds é indicativa. O cálculo continua laminar mesmo quando o programa mostra transição ou turbulência. Efeitos de entrada, rugosidade, curvatura do duto, rarefação, deformação e aquecimento ficam fora do modelo.

Este documento descreve a **revisão local v3** sobre `53a55fbd559aae2af7f07bb480bd2e496a9127d7`. O rótulo v3 identifica a revisão do patch. A versão declarada em `package.json` continua 1.0.0. A identificação da versão para eventual depósito fica sujeita à confirmação dos responsáveis.

## 3. Operação e dados

1. **Geometria em milímetros.** As dez opções paramétricas são círculo, retângulo ou quadrado, elipse, triângulo, trapézio, polígono regular, anel concêntrico ou excêntrico, segmento circular, estádio e perfil estrelado. Há editor de contornos e importação de um subconjunto de SVG. A largura informada determina a escala. Arcos e curvas são amostrados por segmentos. Círculos e elipses SVG usam 512 vértices. O comando de arco usa cerca de 288 segmentos por 90°, no mínimo 18 por comando. A resolução da curva e a da malha são independentes. Transformações SVG precisam estar aplicadas às coordenadas antes da leitura. Conferir largura, área, perímetro e furos após importar.
2. **Domínio.** O motor geral recebe um polígono externo simples e furos internos disjuntos. Recusa, entre outros, contornos degenerados, autointerseções, contatos, furos externos, sobrepostos ou aninhados. A aproximação de uma curva por cordas pode mudar o resultado mesmo com a malha refinada.
3. **Condições.** O usuário informa a vazão em L/min ou a velocidade média em m/s, o comprimento em m e as propriedades do fluido. As opções de biblioteca representam valores constantes. O motor usa μ em Pa·s e ρ em kg/m³. Na entrada personalizada, 1 mPa·s corresponde a 0,001 Pa·s.
4. **Execução.** A simulação principal usa Web Worker com alternativa local. Quando os parâmetros mudam, o aplicativo invalida o resultado anterior e verifica o identificador da resposta. Transfere máscaras Uint8Array e campos de exibição Float64Array. Há comparação de seções, exportação de dados, imagem e relatório para impressão pelo navegador.
5. **Leitura do resultado.** O painel informa o método, a situação numérica, a resolução e as advertências pertinentes. As vistas de velocidade, perfil 2,5D e cisalhamento são representações amostradas. Retângulos alongados e anéis finos dispõem de perfil ampliado com escala indicada. O anel aberto no desenho conserva o perfil radial e altera a representação da forma.
6. **Persistência.** Existe integração com Firebase Authentication e Cloud Firestore. A validação local foi isolada da rede externa durante o uso da interface, sem contas reais. A autenticação, o isolamento entre usuários e a persistência remota carecem de verificação própria.

## 4. Formulação e implementação

### 4.1 Modelo e grandezas físicas

Se G = −dP/dz > 0, a variável auxiliar w = μu/G satisfaz −∇²w = 1 na seção e w = 0 em todas as paredes. Definem-se T = ∫w dA, w̄ = T/A, Dₕ = 4A/P. A área A exclui os furos e o perímetro molhado P inclui suas bordas. As unidades internas de Dₕ, A, w e T são, respectivamente, mm, mm², mm² e mm⁴. Ao passar ao SI, aplicam-se fatores 10⁻³, 10⁻⁶, 10⁻⁶ e 10⁻¹².

| Grandeza | Expressão em unidades coerentes |
| --- | --- |
| Velocidade média, vazão e máximo | U = Q/A, Q [m³/s] = Q [L/min]/60 000, uₘₐₓ = U wₘₐₓ/w̄ |
| Reynolds e fatores de atrito | Re = ρ U Dₕ/μ, Po de Darcy = f_D Re = 2 Dₕ²/w̄, Po de Fanning = Po de Darcy/4 |
| Gradiente e queda de pressão | G = Po de Darcy × μ U/(2 Dₕ²) em Pa/m, ΔP = GL em Pa |
| Cisalhamento | Média nas paredes τ̄ = G Dₕ/4 em Pa. Localmente τ = G abs(∂w/∂n) |
| Altura e potência hidráulica | h_f = ΔP/(ρ × 9,80665) em m, W = Q ΔP em W |
| Resistência geométrica e eficiência | 1/T em m⁻⁴ e 100 × 8πT/A² em %, com exibição limitada a 100% |

### 4.2 Escolha do método

**Anel concêntrico paramétrico.** O motor confere a identificação e todos os vértices gerados antes de usar os raios R > r > 0. A área é π(R−r)(R+r), o perímetro é 2π(R+r) e Dₕ = 2(R−r). Para distância radial s e C = (R²−r²)/(2 ln(R/r)), o perfil é (R²−s²)/4 + C ln(s/R)/2. O máximo ocorre em √C. Para preservar a precisão quando a folga é pequena, usam-se log1p e séries para diferenças próximas de zero. Com z = (R−r)/(R+r) e B = [1−z/atanh(z)]/z², w̄ = (R−r)²(1+B)/16 e Po de Darcy = 128/(1+B), que tende a 96. Um anel excêntrico, editado ou importado é avaliado como polígono pelo método geral.

**Retângulo alongado.** Para quatro vértices sem furo, lados opostos compatíveis, ortogonalidade verificada e razão a/b ≥ 20, com a e b os comprimentos totais, usa-se separação de variáveis nos eixos locais. A média é b²/12 vezes [1 − 192 b/(π⁵a) Σ tanh(nπa/(2b))/n⁵], com 256 termos ímpares. O limite de cauda refere-se à truncatura da integral. O campo e a derivada têm avaliação própria. Os dois métodos analíticos independem da resolução de integração, dispensam resíduo iterativo e GCI e não copiam o Po de comparação.

**Domínio poligonal.** A área é obtida por produtos cruzados e o perímetro pela soma de segmentos. O motor resolve por diferenças finitas com tratamento de fronteira do tipo Shortley–Weller, multigrid geométrico FMG e ciclos V, suavização Gauss–Seidel em duas cores e transferências entre níveis. As interseções de linhas e colunas com as paredes delimitam células cortadas. A fração θ é limitada inferiormente a 0,02 para o cálculo. As ligações que atravessam um sólido ficam bloqueadas mesmo quando suas pontas pertencem ao fluido. Os coeficientes e a solução usam precisão dupla, com frações de corte armazenadas em Float32Array. O critério para aceitar a malha fina é resíduo RMS discreto ≤ 10⁻¹⁰, até 26 ciclos contabilizados no nível fino. A quadratura usa peso h² no interior e h²(θ_oeste + θ_leste)(θ_sul + θ_norte)/4 nos nós junto às paredes.

### 4.3 Resolução, extrapolação e alertas

- Para seções convexas sem furos, mede-se a menor largura entre retas de suporte. Nos demais casos, buscam-se mínimos locais visíveis através do fluido a partir de vértices reentrantes. É uma triagem geométrica. Pontas isoladas e todo detalhe de uma forma livre não têm garantia de detecção. A espessura de uma lâmina sólida e a largura de uma passagem fluida têm efeitos distintos.
- O passo h depende das dimensões efetivas da grade alinhada à hierarquia. Para aceitar a solução geral exigem-se nós internos, Dₕ e a maior extensão cartesiana de cada furo acima de 4h, e passagem detectada de pelo menos 2h. Entre 2h e menos de 6h não há extrapolação. A interface tenta refinar e assinala revisão se a faixa persistir. Abaixo do mínimo, esgotado o refinamento, recusa o cálculo.
- Se solicitado e N ≥ 256, usam-se malhas nominais próximas de N/4, N/2 e N. O ajuste F(h) = F₀ + C₁hᵖ usa os h efetivos e F = Po de Darcy. Exige três soluções resolvidas, passos crescentes da fina à grossa, diferenças sucessivas de mesmo sinal com módulo acima de 10⁻⁸ e p entre 1,1 e 2,6. Sem ajuste aceitável, conserva-se o valor fino. Quando aplicado, o valor extrapolado atualiza a integral e a média. O pico vem da malha fina.
- Denotando por F₁ a fina e por F₂ a intermediária, GCI_fina = 125 abs(F₁−F₀)/F₁ em %. O indicador adicional toma o maior entre esse GCI e 125 abs(F₁−F₂)/[F₁((h₂/h₁)²−1)]. Sem ajuste, mas com três soluções utilizáveis, usa 125 vezes a amplitude das três dividida por F₁. Se houver tentativa anterior válida, inclui também 125 vezes a variação absoluta das saídas dividida pela saída atual. Não se atribui GCI ao valor extrapolado ou aos campos.
- Na interface, o refinamento dobra N até 2048 se a passagem exigir, a estimativa faltar ou exceder 0,1%, ou a razão de velocidades variar mais de 0,5% entre as duas malhas mais finas. Uma sequência sem ordem aceitável recebe ao menos uma verificação adicional quando possível. Na API, `autoRefine` é opcional e desligado por padrão para experimentos de resolução fixa. A resolução nominal não implica uma matriz quadrada N × N.
- A indicação **revisão necessária** pede checagem independente antes do uso quantitativo. O indicador e o GCI podem subestimar o desvio real. Não cobrem a representação da geometria, a validade física ou o erro de cada sonda. A grade de exibição tem redução independente nos eixos. A interpolação sobre ela não substitui a solução fina. O máximo de cisalhamento junto a cantos reentrantes pode não convergir.

### 4.4 Verificação local reproduzível

A tabela mostra os valores do script original em N nominal fixo 1024, com Richardson quando aplicável. Os erros relativos usam os números antes do arredondamento.

| Seção | Po de Darcy de referência | Resultado | Desvio absoluto relativo |
| --- | ---: | ---: | ---: |
| Círculo | 64,00000000 | 63,99998988 | 0,00001581% |
| Quadrado | 56,90830754 | 56,90830754 | 5,71 × 10⁻⁹ % |
| Retângulo 4:1 | 72,93110732 | 72,93109696 | 0,00001421% |
| Semicírculo | 63,06732556 | 63,06723765 | 0,00013938% |
| Anel concêntrico r/R = 0,5 | 95,25016064 | 95,25016064 | 8,95 × 10⁻¹⁴ % |

Com Node.js 24, executar na pasta do projeto os comandos abaixo.

```bash
for n in 256 512 1024 2048
do
  node scripts/validate-poiseuille.mjs "$n"
done
node scripts/validate-thin-walls.mjs
node scripts/validate-adaptive.mjs
```

Na validação independente desta revisão, os 33 casos analíticos em dois modos de entrada, com N inicial 256 e refinamento automático, tiveram desvios máximos de 0,00279% em Po de Darcy e 0,00739% em velocidade máxima, arredondados para cima. O retângulo 20 × 0,02 mm deu Po de Darcy 95,86870876. No ensaio de duas lâminas de 0,02 mm deslocadas, o refinamento automático chegou a N = 2048 e Po de Darcy 64,58511440, com aviso de revisão devido à sequência sem ordem confirmada. A referência por elementos finitos foi 64,58647692.

As metas desses ensaios não são garantias gerais. Em particular, malhas fixas grosseiras podem falhar, contornos poligonais de anéis estreitos não herdam a solução radial e o comportamento físico em folgas nanométricas exige outro exame. Os resultados completos, séries, referências, malhas e limitações estão no relatório de validação local e em suas tabelas.

## 5. Estrutura do código

| Componente | Responsabilidade |
| --- | --- |
| `src/App.tsx`, `src/types/duct.ts` | Estado, identificação de solicitações e contratos de dados |
| `src/engine/geometry.ts`, `svgParser.ts` | Geradores paramétricos, validação geométrica e leitura de contornos |
| `src/engine/annulusExact.ts`, `rectangleSeries.ts` | Soluções especializadas e sondas analíticas |
| `src/engine/fluidGap.ts`, `meshVerification.ts` | Passagens detectáveis, ajuste de ordem e estimativas de malha |
| `src/engine/multigridSolver.ts`, `solver.worker.ts`, `poissonSolver.ts` | Motor ativo, processamento em segundo plano e sonda. O solucionador SOR legado não é o motor da interface |
| `src/components/`, `src/utils/formatters.ts` | Editor, visualização, perfis, avisos, comparação, relatório e exportação |
| `src/lib/firebase.ts`, `firestore.rules` | Integração de nuvem e regras de acesso |
| `scripts/validate-*.mjs` | Ensaios executáveis locais de regressão |

## 6. Identificação da versão e guarda dos materiais

Antes de fixar a versão para eventual depósito, os responsáveis precisam confirmar autoria, titularidade, data, versão e conteúdo do pacote com a instituição competente. Consultar a orientação institucional do [Nupitec/CDT](https://cdt.unb.br/pt-br/perguntas-frequentes-sobre-programas-de-computador) e o [guia vigente do INPI](https://www.gov.br/inpi/pt-br/servicos/programas-de-computador/guia-basico).

Guardar o pacote final exato com fontes, dependências identificadas pelo lockfile e documentação correspondente. Excluir diretórios gerados, históricos de trabalho e credenciais privadas. Se for usado SHA-512, gerar o resumo do arquivo fechado e preservar esses mesmos bytes. O hash do patch ou do pacote de validação identifica apenas aquele artefato. Esta revisão técnica não comprova titularidade, protocolo ou registro.
