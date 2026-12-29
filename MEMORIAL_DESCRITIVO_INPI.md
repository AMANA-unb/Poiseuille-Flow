# MEMORIAL DESCRITIVO TÉCNICO — REGISTRO DE PROGRAMA DE COMPUTADOR (INPI)

**DOCUMENTO CONFIDENCIAL DE PROPRIEDADE INTELECTUAL**  
Este memorial acompanha o código-fonte do programa **Poiseuille Studio** para fins de **Registro de Programa de Computador (RPC)** junto ao **Instituto Nacional da Propriedade Industrial (INPI)**, nos termos da Lei nº 9.609/1998 e da Lei nº 9.610/1998.

---

## 1. Ficha Técnica para Preenchimento no Portal e-INPI

| Campo no Formulário e-INPI | Informação Sugerida |
| :--- | :--- |
| **Título do Programa** | Poiseuille Studio |
| **Versão** | 1.0.0 |
| **Autor e Titular** | [Preencher nome completo no portal e-INPI] |
| **E-mail do Titular** | [Preencher e-mail do titular no portal e-INPI] |
| **Data de Criação / Conclusão** | Dezembro de 2026 *(ajustar se necessário para a data exata do depósito)* |
| **Linguagens de Programação** | TypeScript, JavaScript, HTML5, CSS3 |
| **Campo de Aplicação (Sugestão INPI)** | `EG-01` (Engenharia) / `CI-01` (Científico) / `IN-04` (Industrial) |
| **Tipo de Programa (Sugestão INPI)** | `SM-01` (Simulação e Modelagem) / `CA-02` (Projeto Assistido por Computador — CAD) |
| **Plataforma / Ambiente** | Aplicação Web multiplataforma (navegadores modernos com suporte a HTML5 Canvas e Web Workers) |
| **Algoritmo de Hash (INPI)** | SHA-512 (gerado a partir do arquivo `.zip` contendo o código-fonte e este memorial) |

---

## 2. Objetivo e Finalidade do Software

O **Poiseuille Studio** é um software de engenharia voltado para a determinação direta e de alta precisão da **perda de carga inerente à geometria da seção transversal de dutos, canais e microcanais** em escoamento laminar plenamente desenvolvido, expressa pelo **Número de Poiseuille** ($Po = f_D \cdot Re$).

Diferentemente de tabelas clássicas de mecânica dos fluidos — restritas a poucas seções padronizadas (círculo, quadrado, retângulo e anel concêntrico) — o software permite que engenheiros, projetistas e indústrias insiram **qualquer geometria transversal arbitrária**, inclusive perfis não convexos e seções com múltiplos furos ou obstáculos internos, obtendo em segundos:

- O **Número de Poiseuille** de Darcy ($Po = f_D \cdot Re$) e de Fanning ($f_F \cdot Re = Po / 4$) com precisão validada até a 4ª casa decimal (confirmando a 3ª casa) e estimativa quantitativa de incerteza numérica;
- Propriedades geométricas exatas da seção: Área molhada ($A$), Perímetro molhado ($P$), Diâmetro Hidráulico ($D_h = 4A/P$) e dimensão de envelope ($L \times H$);
- Desempenho hidráulico para qualquer fluido de trabalho (padrão ou personalizado): Gradiente de pressão ($\Delta P / L$), Perda de carga total ($\Delta P$), Altura manométrica de perda ($h_f$), Número de Reynolds ($Re$), razão de velocidades ($u_{\max}/\bar{u}$), tensão de cisalhamento média e máxima na parede ($\tau_w$), potência de bombeamento ($W$) e eficiência hidráulica relativa ao duto circular equivalente;
- Visualização interativa do campo de velocidades 2D (com isolinhas, malha e sonda de inspeção ponto a ponto), perfil tridimensional isométrico 2.5D e mapa de tensão de cisalhamento na parede;
- Comparação direta entre múltiplas geometrias candidatas;
- Armazenamento em nuvem autenticado dos estudos e emissão de **Relatório Técnico A4** pronto para entrega corporativa e impressão/PDF.

---

## 3. Funcionalidades Principais

1. **Três Modos de Definição da Seção Transversal**
   - **Formas Paramétricas (10 perfis prontos):** Circular, Retangular, Quadrada, Elíptica, Anular Concêntrica, Anular Excêntrica, Triangular Isósceles, Poligonal Regular (N lados), Semicircular e Estádio (oblonga), com ajuste contínuo de dimensões em milímetros.
   - **Desenho Livre CAD 2D:** Editor interativo sobre tela com grade calibrada para criação de polígonos arbitrários, traçado à mão livre suavizado, edição direta de vértices e inserção de até 4 furos internos (obstáculos sólidos no interior do duto).
   - **Importação Vetorial SVG:** Leitura segura de arquivos ou trechos SVG (`<path>`, `<polygon>`, `<rect>`, `<circle>`, `<ellipse>`, `<polyline>`), com amostragem de curvas de Bézier e arcos, detecção automática de contornos internos (furos) e calibração dimensional em milímetros.

2. **Gestão de Fluido de Trabalho e Condições de Operação**
   - Biblioteca integrada de fluidos industriais e laboratoriais (Água, Ar, Óleo Hidráulico ISO 46, Glicerina, Etilenoglicol 50% e Sangue);
   - Modo **Outro (Personalizado)** com entrada direta de nome, viscosidade dinâmica ($\mu$ em $\text{mPa}\cdot\text{s}$) e massa específica ($\rho$ em $\text{kg/m}^3$), acessível tanto pela barra rápida quanto pelo painel lateral;
   - Entrada de regime por **Vazão Volumétrica** ($Q$ em L/min) ou **Velocidade Média** ($\bar{u}$ em m/s) e comprimento do duto ($L$ em m).

3. **Motor Numérico de Alta Precisão em Segundo Plano (Web Worker)**
   - Execução assíncrona em thread dedicada (`Web Worker`), mantendo a interface fluida durante cálculos em malhas refinadas de $256\times256$ até $2048\times2048$;
   - Transferência otimizada de buffers tipados (`Float32Array` / `Uint8Array`).

4. **Visualização, Comparação, Nuvem e Relatório Corporativo**
   - Modos **Mapa 2D**, **Perfil 2.5D** e **Tensão na Parede**, com escalas cromáticas selecionáveis (Viridis, Ciano-Âmbar e Térmica), alternância entre tema **Claro CAD** e **Escuro CFD** e exportação de imagem PNG;
   - **Comparador Multi-Seção** com ordenação e carga de seções clássicas de referência;
   - **Biblioteca em Nuvem** via Firebase Authentication (Google) e Cloud Firestore, isolada por usuário com regras de segurança estritas;
   - **Relatório Técnico A4** com desenho vetorial cotado da geometria analisada, mapa do campo de velocidade, tabela de resultados hidráulicos e geométricos, exportação CSV/JSON e impressão direta em PDF.

---

## 4. Formulação Físico-Matemática e Método Computacional

Para escoamento laminar, incompressível, newtoniano e plenamente desenvolvido em um duto reto de seção transversal arbitrária $\Omega$ com contorno sólido $\partial\Omega$, a equação de Navier-Stokes axial reduz-se à equação de Poisson bidimensional:

$$-\nabla^2 w(x, y) = 1 \quad \text{em } \Omega, \qquad w(x, y) = 0 \quad \text{em } \partial\Omega$$

onde $w(x,y) = \dfrac{\mu \, u(x,y)}{(-\mathrm{d}P/\mathrm{d}z)}$ representa o campo de velocidade normalizado.

A partir da solução $w(x,y)$, o programa calcula as grandezas fundamentais:

- **Área e Perímetro Molhado:** $A = \iint_\Omega \mathrm{d}A$ (via fórmula de Gauss/Shoelace descontando furos internos) e $P = \oint_{\partial\Omega} \mathrm{d}s$;
- **Diâmetro Hidráulico:** $D_h = \dfrac{4A}{P}$;
- **Velocidade Normalizada Média:** $\bar{w} = \dfrac{1}{A}\iint_\Omega w\,\mathrm{d}A$;
- **Número de Poiseuille (Darcy):**
  $$Po = f_D \cdot Re = \dfrac{2\,D_h^2}{\bar{w}}$$
- **Gradiente de Pressão Laminar:**
  $$\dfrac{\Delta P}{L} = \dfrac{Po \cdot \mu \cdot \bar{u}}{2\,D_h^2}$$
- **Perda de Carga Manométrica:** $h_f = \dfrac{\Delta P}{\rho g}$;
- **Tensão de Cisalhamento na Parede:** $\tau_w = \mu \left|\dfrac{\partial u}{\partial n}\right|_{\partial\Omega}$, com valor médio $\bar{\tau}_w = \dfrac{D_h}{4}\dfrac{\Delta P}{L}$.

### Implementação Numérica de Alta Precisão
1. **Classificação de Domínio e Células Cortadas (Scanline $O(N \cdot M)$):** Varredura exata horizontal e vertical das arestas do polígono externo e dos furos internos para determinar a máscara de interior e as frações de distância exatas até o contorno ($\theta_W, \theta_E, \theta_S, \theta_N$).
2. **Discretização de Contorno Curvo (Shortley-Weller):** Aplicação de estêncil de diferenças finitas de 2ª ordem adaptado para células cortadas junto a $\partial\Omega$, eliminando o erro de "escada" (*staircasing*) típico de malhas cartesianas comuns.
3. **Resolução Multigrid Geométrico (FMG + V-Cycles):** Hierarquia de malhas alinhadas ($2^k m + 1$) com suavização Red-Black Gauss-Seidel, restrição ponderada em domínios cortados e prolongação bilinear, atingindo convergência acelerada em tempo $O(N_{\text{nós}})$.
4. **Quadratura Composta de Contorno e Extrapolação de Richardson em 3 Malhas:** Integração trapezoidal corrigida nas fronteiras cortadas combinada com extrapolação de Richardson em três níveis de malha ($h$, $2h$, $4h$) para refinamento assintótico e estimativa da incerteza numérica (GCI).

### Benchmarks de Validação Numérica (Malha $1024 \times 1024$)

| Seção Transversal | Valor Analítico ($Po$) | Resultado do Software ($Po$) | Desvio Absoluto |
| :--- | :---: | :---: | :---: |
| Círculo | `64,0000` | `64,0000` | `-0,00001` |
| Quadrado | `56,9083` | `56,9083` | `+0,00003` |
| Retângulo (razão 4:1) | `72,9311` | `72,9311` | `+0,00001` |
| Semicírculo | `63,0672` | `63,0672` | `+0,00004` |
| Anel Concêntrico ($r_i/r_o = 0{,}5$) | `95,2502` | `95,2498` | `-0,00040` |

---

## 5. Estrutura Modular do Código-Fonte

```text
/
├── index.html                        # Ponto de entrada HTML e metadados do aplicativo
├── package.json                      # Dependências e scripts de compilação
├── vite.config.ts                    # Configuração do bundler Vite + Tailwind CSS
├── tsconfig.json                     # Configuração TypeScript estrita
├── firestore.rules                   # Regras de segurança e validação de dados em nuvem
├── firebase-blueprint.json           # Esquema estrutural das coleções persistentes
├── MEMORIAL_DESCRITIVO_INPI.md       # Este documento técnico de registro
└── src/
    ├── main.tsx                      # Inicialização React e ErrorBoundary global
    ├── App.tsx                       # Orquestração da aplicação, Worker e estado global
    ├── index.css                     # Estilos globais, tema Claro CAD / Escuro CFD e impressão A4
    ├── types/
    │   └── duct.ts                   # Contratos e tipos TypeScript de geometria, fluido e resultados
    ├── engine/
    │   ├── geometry.ts               # Geradores paramétricos, presets de fluidos e matemática poligonal
    │   ├── multigridSolver.ts        # Motor numérico Multigrid + Shortley-Weller + Richardson
    │   ├── poissonSolver.ts          # Sonda de campo contínuo (interpolação bilinear) e utilitários
    │   ├── solver.worker.ts          # Web Worker assíncrono para cálculos sem bloqueio da interface
    │   └── svgParser.ts              # Interpretador seguro de geometrias SVG e detecção de furos
    ├── components/
    │   ├── GeometryControlPanel.tsx  # Controles de geometria (paramétrico, CAD, SVG) e fluidos
    │   ├── FlowViewportCanvas.tsx    # Canvas interativo 2D, 2.5D, tensão na parede e editor CAD
    │   ├── MetricsDashboard.tsx      # Painel de indicadores hidráulicos e Número de Poiseuille
    │   ├── ComparatorView.tsx        # Comparador tabular e gráfico entre múltiplas seções
    │   ├── LibraryView.tsx           # Biblioteca em nuvem de estudos salvos
    │   ├── TechnicalReportView.tsx   # Relatório técnico A4 com desenho cotado e mapa de velocidade
    │   └── ErrorBoundary.tsx         # Proteção contra falhas de renderização
    ├── lib/
    │   └── firebase.ts               # Integração autenticada com Firebase Auth e Cloud Firestore
    └── utils/
        └── formatters.ts             # Formatação numérica PT-BR e rótulos técnicos
```

---

## 6. Guia Passo a Passo para Protocolo no INPI (Geração do `.zip` e Hash SHA-512)

> **Importante:** No Registro de Programa de Computador do INPI, **você NÃO envia o código-fonte ao INPI**. Você envia apenas o **resumo digital (hash SHA-512)** gerado a partir do pacote `.zip` fechado e guarda o arquivo `.zip` original em local seguro e inalterado (nuvem criptografada + backup offline) como prova jurídica de autoria e anterioridade.

### Passo 1 — Exportar e Limpar o Pacote do Código-Fonte
1. Exporte/baixe o projeto completo (por exemplo, sincronizando com o GitHub e baixando o repositório).
2. Crie uma pasta chamada `PoiseuilleStudio_v1.0_INPI` contendo todos os arquivos do projeto (`src/`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `firestore.rules`, `MEMORIAL_DESCRITIVO_INPI.md`, etc.).
3. **Remova** (se existirem) pastas geradas automaticamente ou credenciais privadas antes de compactar: `node_modules/`, `dist/`, `.git/` e arquivos `.env`.
4. Compacte a pasta inteira em um único arquivo: **`PoiseuilleStudio_v1.0_INPI.zip`**.

### Passo 2 — Gerar o Hash Criptográfico SHA-512
Execute **um** dos comandos abaixo no computador onde salvou o `.zip`:

- **Windows (PowerShell):**
  ```powershell
  Get-FileHash -Path ".\PoiseuilleStudio_v1.0_INPI.zip" -Algorithm SHA512 | Format-List
  ```
- **macOS (Terminal):**
  ```bash
  shasum -a 512 PoiseuilleStudio_v1.0_INPI.zip
  ```
- **Linux (Terminal):**
  ```bash
  sha512sum PoiseuilleStudio_v1.0_INPI.zip
  ```

Copie exatamente a sequência hexadecimal de 128 caracteres retornada. **Não modifique nem recompacte** o arquivo `.zip` após gerar esse hash (qualquer alteração de 1 byte muda completamente o SHA-512).

### Passo 3 — Protocolar no Portal e-INPI
1. Acesse o portal do **INPI** (`gov.br/inpi`) → **Programa de Computador** → **e-INPI**.
2. Emita e pague a **GRU** (Guia de Recolhimento da União) correspondente ao serviço *Pedido de Registro de Programa de Computador* (código `730` — verifique o desconto para Pessoa Física).
3. Após a compensação da GRU, acesse o sistema **e-Software** com o número da GRU paga.
4. Preencha os dados da **Seção 1** deste memorial, selecione **Algoritmo SHA-512**, cole o hash gerado no Passo 2 e anexe a **Declaração de Veracidade (DV)** gerada pelo próprio sistema (assinada digitalmente com conta **gov.br** nível Prata/Ouro ou certificado digital).
5. Conclua o envio e guarde o protocolo junto com o arquivo `PoiseuilleStudio_v1.0_INPI.zip` original.

---

*Documento técnico preparado para registro de programa de computador — Poiseuille Studio v1.0.0.*
