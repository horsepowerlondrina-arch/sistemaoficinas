import { useState } from "react";
import { PageHeading } from "../components/ui";
import "./attendancePreview.css";

const stages = ["Novo contato", "Em atendimento", "Aguardando orçamento", "Aguardando cliente", "Agendado", "Finalizado"];
const examples = [
  { name: "Cliente de teste A", message: "Olá! Gostaria de agendar uma revisão.", stage: 0 },
  { name: "Cliente de teste B", message: "Vocês conseguiram conferir o orçamento?", stage: 2 },
];

export function AttendancePreview() {
  const [conversations, setConversations] = useState(examples);
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [replies, setReplies] = useState<Record<number, string[]>>({});
  const [owners, setOwners] = useState<Record<number, string>>({});
  const [responsible, setResponsible] = useState("");
  function move(index: number, stage: number) {
    setConversations(current => current.map((item, position) =>
      position === index ? { ...item, stage } : item));
  }
  const conversation = conversations[selected];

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
    <div className="attendance-board" aria-label="Etapas de atendimento">
      {stages.map((stage, stageIndex) => <section className="panel attendance-column" key={stage} onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault();
        const index = event.dataTransfer.getData("application/x-attendance-card");
        if (/^\d+$/.test(index)) move(Number(index), stageIndex);
      }}>
        <h2>{stage}</h2>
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
    <section className="panel attendance-conversation" aria-label="Conversa selecionada">
      <h2>{conversation.name}</h2>
      <p className="attendance-message">{conversation.message}</p>
      <div className="attendance-fields">
      <label>Etapa <select value={conversation.stage} onChange={event => {
        const stage = Number(event.target.value);
        move(selected, stage);
      }}>{stages.map((stage, index) => <option key={stage} value={index}>{stage}</option>)}</select></label>
      <label>Responsável <select value={owners[selected] || ""} onChange={event => {
        const owner = event.target.value;
        setOwners(current => ({ ...current, [selected]: owner }));
      }}><option value="">Sem responsável</option><option>Atendente de teste</option></select></label>
      </div>
      <ol aria-label="Histórico de respostas simuladas">
        {(replies[selected] || []).map((message, index) => <li key={index}>{message} · Simulada</li>)}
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
    </section>
  </section>;
}
