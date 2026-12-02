import { useState } from "react";
import { PageHeading } from "../components/ui";
import "./attendancePreview.css";

const initialStages = ["Novo contato", "Em atendimento", "Aguardando orçamento", "Aguardando cliente", "Agendado", "Finalizado"];
type Example = {
  name: string;
  message: string;
  stage: number;
  order?: { number: string; vehicle: string; status: string };
  history: [boolean, string, string][];
};

const examples: Example[] = [
  { name: "Cliente de teste A", stage: 3, message: "Pode me mandar o resumo e dizer se consigo retirar amanhã?", order: { number: "TESTE-101", vehicle: "Hatch de teste", status: "Aguardando autorização" }, history: [
    [false, "09:12", "Bom dia! O carro começou a fazer barulho quando freio. Posso levar hoje?"],
    [true, "09:14", "Pode trazer às 10h. Na chegada, abrimos a OS e fazemos a inspeção."],
    [false, "10:08", "Deixei o carro aí. Conseguem me avisar antes de trocar alguma peça?"],
    [true, "11:36", "A inspeção apontou desgaste nas pastilhas dianteiras. A OS TESTE-101 está aguardando sua autorização."],
  ] },
  { name: "Cliente de teste B", stage: 2, message: "Me avisa quando tiver o valor, por favor.", order: { number: "TESTE-102", vehicle: "Sedã de teste", status: "Em diagnóstico" }, history: [
    [false, "10:05", "Oi, vocês descobriram por que a luz da injeção acendeu?"],
    [true, "10:19", "Já começamos o diagnóstico. Vamos conferir o código antes de montar o orçamento."],
  ] },
  { name: "Contato temporário", stage: 0, message: "Olá! Vocês fazem revisão antes de viagem?", history: [] },
  { name: "Cliente de teste C", stage: 4, message: "Combinado. Obrigado!", order: { number: "TESTE-103", vehicle: "SUV de teste", status: "Recepção agendada" }, history: [
    [false, "08:31", "Consegue marcar minha revisão para sexta?"],
    [true, "08:35", "Agendado para sexta, às 8h30."],
  ] },
];

export function AttendancePreview() {
  const [tab, setTab] = useState<"conversations" | "settings">("conversations");
  const [conversations, setConversations] = useState(examples);
  const [selected, setSelected] = useState<number | null>(0);
  const [stages, setStages] = useState(initialStages);
  const [newStage, setNewStage] = useState("");
  const [stageOrder, setStageOrder] = useState(initialStages.map((_, index) => index));
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [replies, setReplies] = useState<Record<number, string[]>>({});
  const [owners, setOwners] = useState<Record<number, string>>({});
  const [responsible, setResponsible] = useState("");
  function move(index: number, stage: number) {
    setConversations(current => current.map((item, position) =>
      position === index ? { ...item, stage } : item));
  }
  const conversation = selected === null ? null : conversations[selected];

  return <section className="attendance-preview" aria-label="Atendimento">
    <PageHeading title="Atendimento" description="Organize conversas fictícias e simule respostas." />
    <nav className="attendance-tabs" aria-label="Áreas do Atendimento">
      <button type="button" className={tab === "conversations" ? "button primary" : "button"} aria-pressed={tab === "conversations"} onClick={() => setTab("conversations")}>Conversas</button>
      <button type="button" className={tab === "settings" ? "button primary" : "button"} aria-pressed={tab === "settings"} onClick={() => setTab("settings")}>Configuração</button>
    </nav>
    <div hidden={tab !== "settings"}>
    <details className="panel attendance-filters">
      <summary>Configurar WhatsApp</summary>
      <p>O Atendimento está em demonstração. Prepare um número de teste para validar o envio e recebimento quando a integração estiver disponível.</p>
      <ol>
        <li>Abra o aplicativo do OSDrive no painel da Meta e acesse a configuração da API do WhatsApp.</li>
        <li>Selecione o número de teste da Meta e adicione um celular que você controla como destinatário.</li>
        <li>Envie a mensagem de teste pelo painel da Meta para confirmar que o celular recebe mensagens.</li>
      </ol>
      <a className="button" href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Abrir painel da Meta</a>
    </details>
    <details className="panel attendance-filters">
      <summary>Configurar colunas</summary>
      {stageOrder.map((id, position) => <div className="attendance-fields" key={id}>
        <label>Nome da coluna {position + 1}<input maxLength={48} value={stages[id]} onChange={event => {
          const name = event.target.value;
          setStages(current => current.map((value, index) => index === id ? name : value));
        }} /></label>
        <button type="button" className="button" disabled={position === 0} onClick={() => {
          setStageOrder(current => {
            const next = [...current];
            [next[position - 1], next[position]] = [next[position], next[position - 1]];
            return next;
          });
        }}>Mover para antes</button>
      </div>)}
      <form className="attendance-fields" onSubmit={event => {
        event.preventDefault();
        const name = newStage.trim();
        if (!name) return;
        setStageOrder(current => [...current, stages.length]);
        setStages(current => [...current, name]);
        setNewStage("");
      }}>
        <label>Nova coluna<input maxLength={48} value={newStage} onChange={event => setNewStage(event.target.value)} /></label>
        <button className="button" disabled={!newStage.trim()}>Adicionar coluna</button>
      </form>
    </details>
    </div>
    <div hidden={tab !== "conversations"}>
    <div className="panel attendance-fields attendance-filters">
    <label>Pesquisar conversas <input value={query} onChange={event => setQuery(event.target.value)} /></label>
    <label>Responsável <select value={responsible} onChange={event => setResponsible(event.target.value)}>
      <option value="">Todos</option><option value="none">Sem responsável</option><option>Atendente de teste</option>
    </select></label>
    </div>
    <div className="attendance-board" aria-label="Etapas de atendimento">
      {stageOrder.map(stageIndex => <section className="panel attendance-column" key={stageIndex} onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault();
        const index = event.dataTransfer.getData("application/x-attendance-card");
        if (/^\d+$/.test(index)) move(Number(index), stageIndex);
      }}>
        <h2>{stages[stageIndex].trim() || "Sem nome"}</h2>
        {conversations.map((item, index) => item.stage === stageIndex &&
          (!responsible || (owners[index] || "none") === responsible) &&
          (item.name + " " + item.message).toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")) &&
          <button className="button attendance-card" type="button" aria-pressed={selected === index} key={item.name} draggable onDragStart={event => event.dataTransfer.setData("application/x-attendance-card", String(index))}
            onClick={() => { setSelected(index); setDraft(""); }}>
            <strong>{item.name}</strong>
            <span>{item.message}</span>
          </button>)}
      </section>)}
    </div>
    {selected !== null && conversation && <section className="panel attendance-conversation" aria-label="Conversa selecionada">
      <h2>{conversation.name}</h2>
      <button type="button" className="button" onClick={() => { setSelected(null); setDraft(""); }}>Fechar conversa</button>
      
      <div className="attendance-fields">
      <label>Etapa <select value={conversation.stage} onChange={event => {
        const stage = Number(event.target.value);
        move(selected, stage);
      }}>{stageOrder.map(index => <option key={index} value={index}>{stages[index].trim() || "Sem nome"}</option>)}</select></label>
      <label>Responsável <select value={owners[selected] || ""} onChange={event => {
        const owner = event.target.value;
        setOwners(current => ({ ...current, [selected]: owner }));
      }}><option value="">Sem responsável</option><option>Atendente de teste</option></select></label>
      </div>
      <div className="attendance-detail">
      <div>
      <ol className="attendance-history" aria-label="Histórico da conversa">
        {conversation.history.map(([outgoing, time, message], index) => <li key={index} className={outgoing ? "attendance-message outgoing" : "attendance-message incoming"}>{message}<small>{time}</small></li>)}
        <li className="attendance-message incoming">{conversation.message}</li>
        {(replies[selected] || []).map((message, index) => <li className="attendance-message outgoing" key={"reply-" + index}>{message}<small>Simulada</small></li>)}
      </ol>
      </div>
      <aside aria-label="Ordens de serviço abertas">
        <h3>OS abertas</h3>
        {conversation.order ? <>
        <p>{conversation.order.number} · {conversation.order.vehicle} · {conversation.order.status}</p>
        <button type="button" className="button" onClick={() => {
          const order = conversation.order;
          if (!order) return;
          setDraft(current => [current.trim(), `OS ${order.number} · ${order.vehicle}\nStatus: ${order.status}.`].filter(Boolean).join("\n\n"));
        }}>Inserir resumo na resposta</button>
        </> : <p>Nenhuma ordem vinculada.</p>}
      </aside>
      </div>
      <form className="attendance-reply" onSubmit={event => {
        event.preventDefault();
        const message = draft.trim();
        if (!message) return;
        setReplies(current => ({ ...current, [selected]: [...(current[selected] || []), message] }));
        setDraft("");
      }}>
        <label>Resposta de teste <textarea value={draft} maxLength={4096} onChange={event => setDraft(event.target.value)} /></label>
        <button className="button primary" disabled={!draft.trim()}>Simular envio</button>
      </form>
    </section>}
    </div>
  </section>;
}
