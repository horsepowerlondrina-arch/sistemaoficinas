import { useState } from "react";
import { PageHeading } from "../components/ui";
import "./attendancePreview.css";

const initialStages = ["Novo contato", "Em atendimento", "Aguardando orçamento", "Aguardando cliente", "Agendado", "Finalizado"];
const examples = [
  { name: "Cliente de teste A", message: "Olá! Gostaria de agendar uma revisão.", stage: 0, order: { number: "TESTE-101", vehicle: "Veículo de teste A", status: "Em diagnóstico" } },
  { name: "Cliente de teste B", message: "Vocês conseguiram conferir o orçamento?", stage: 2, order: { number: "TESTE-102", vehicle: "Veículo de teste B", status: "Aguardando aprovação" } },
];

export function AttendancePreview() {
  const [conversations, setConversations] = useState(examples);
  const [selected, setSelected] = useState<number | null>(null);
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
    <div className="panel attendance-fields attendance-filters">
    <label>Pesquisar conversas <input value={query} onChange={event => setQuery(event.target.value)} /></label>
    <label>Responsável <select value={responsible} onChange={event => setResponsible(event.target.value)}>
      <option value="">Todos</option><option value="none">Sem responsável</option><option>Atendente de teste</option>
    </select></label>
    </div>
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
      <p className="attendance-message">{conversation.message}</p>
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
      <aside aria-label="Ordens de serviço abertas">
        <h3>Ordem de serviço de teste</h3>
        <p>{conversation.order.number} · {conversation.order.vehicle} · {conversation.order.status}</p>
        <button type="button" className="button" onClick={() => {
          const order = conversation.order;
          setDraft(current => [current.trim(), `OS ${order.number} · ${order.vehicle}\nStatus: ${order.status}.`].filter(Boolean).join("\n\n"));
        }}>Inserir resumo na resposta</button>
      </aside>
      <ol aria-label="Histórico de respostas simuladas">
        {(replies[selected] || []).map((message, index) => <li className="attendance-message" key={index}>{message} · Simulada</li>)}
      </ol>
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
  </section>;
}
