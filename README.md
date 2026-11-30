# Semáforo de Expedição — widget + painel

Valida cada pedido/NF-e do Omie e avisa a equipe **sem travar nenhuma ação**:

- **Widget** (Electron): pílula pequena, sempre por cima de tudo e arrastável pela alça (⋮⋮).
  - *Tudo ok*: mostra quantas notas passaram hoje. Clique para ver a fila.
  - *Atenção (amarelo)*: expande sozinho, borda âmbar, aviso sonoro curto. "Conferido" recolhe.
  - *Urgente (vermelho)*: fica em destaque e o som repete até alguém marcar "Ciente".
  - Botão direito: abrir painel, trocar perfil (Faturamento / Supervisor / Expedição), simular nota, sair.
- **Painel web** (`http://localhost:3333`): registros de NF-e com resumo do dia, filtros, detalhe,
  histórico de quem respondeu e exportação CSV; páginas de Regras e Usuários.
- **Motor de regras** (`server/regras.js`): R1–R8 do quadro "Regras do semáforo". Vale o alerta mais grave.

## Fase atual: simulação

O app roda **em modo simulação**: dados de exemplo e uma nota simulada por minuto, sem ligação com o Omie.
O painel mostra o selo "Simulação" e "Dados simulados · sem Omie"; o widget mostra "Simulação" na fila e no
menu do botão direito. Para sair da simulação (quando o webhook real estiver pronto): `DEMO=0`.

## Rodar

```powershell
npm install
npm start          # widget + servidor local (com dados de exemplo)
npm run server     # só o servidor/painel
npm test           # testes do motor de regras
npm run build      # testes + instalador e .exe portátil em dist/
```

O build gera em `dist/`:
- `Semaforo de Expedicao-0.1.0-instalador.exe`: instala para o usuário e cria atalho na área de trabalho.
- `Semaforo de Expedicao-0.1.0-portatil.exe`: roda direto, sem instalar.

O executável não é assinado: na primeira vez o Windows SmartScreen pode avisar ("Mais informações" → "Executar assim mesmo").

Se o build falhar com "Cannot create symbolic link" (winCodeSign), extraia o pacote sem a pasta `darwin`
em `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0` ou ative o Modo de Desenvolvedor do Windows.

## Configuração (variáveis de ambiente)

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | `3333` | Porta do servidor |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` para outras máquinas/Omie alcançarem o servidor |
| `DEMO` | ligado | `DEMO=0` desliga os dados de exemplo e o gerador de notas |
| `DEMO_INTERVAL` | `60` | Segundos entre notas simuladas (`0` = nenhuma) |
| `UF_EMPRESA` | `SP` | UF da distribuidora (define CFOP 5.xxx × 6.xxx) |
| `OMIE_URL` | `https://app.omie.com.br/` | Link dos botões "Abrir no Omie/ERP" |
| `WEBHOOK_TOKEN` | — | Se definido, o webhook exige `?token=` |
| `SEMAFORO_URL` | — | No widget: usa um servidor já no ar em vez de subir um local |

## API

- `GET /api/notas` · `GET /api/regras` · `GET /api/config`
- `GET /api/eventos`: eventos em tempo real (SSE, evento `nota`)
- `POST /api/notas/:id/resposta` `{ "por": "Faturamento" }`: Conferido (Atenção) ou Ciente (Urgente)
- `POST /webhook/omie`: recebe a nota já normalizada:
  `{ numero, cliente, cnpj, uf, origem, itens: [{ produto, sku, tipo: quimico|aparelho|bonificacao, qtd, preco, cfop }], historicoCliente: [{ sku, qtd, preco, cfop, data }] }`

## Ainda falta

- Ligar o webhook real do Omie: ele avisa só o evento/ID, então é preciso buscar o pedido, os itens e o
  histórico do cliente na API do Omie e montar o corpo acima.
- Tabela produto → tipo (químico / aparelho / bonificação) a partir do cadastro do Omie.
- Guardar as notas num banco (hoje ficam em memória e somem ao reiniciar).
- Os parâmetros ainda abertos no quadro de regras: janela de 6 ou 12 meses, cálculo da média, tempo do
  aviso sem resposta (P6).
