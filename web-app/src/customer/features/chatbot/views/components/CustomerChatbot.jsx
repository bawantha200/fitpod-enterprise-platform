import { useEffect, useId, useRef, useState } from 'react';
import { ArrowUp, Bot, CircleHelp, LockKeyhole, MessageCircle, Minus, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import useChatbotViewModel from '../../viewmodels/useChatbotViewModel';
import { getChatbotBranding, MAX_QUESTION_LENGTH } from '../../models/chatbotModel';
import './customerChatbot.css';

function formatTimestamp(timestamp) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(timestamp);
}

function ChatMessage({ message }) {
  const assistant = message.role === 'assistant';
  return <article className={`fitpod-chat-message ${assistant ? 'is-assistant' : 'is-customer'}`}>
    {assistant && <span className="fitpod-chat-avatar" aria-hidden="true"><Bot size={17} /></span>}
    <div className="fitpod-chat-message-body">
      <p className={`fitpod-chat-bubble ${message.kind === 'welcome' ? 'is-preview' : ''}`}>{message.text}</p>
      <time dateTime={new Date(message.timestamp).toISOString()}>{formatTimestamp(message.timestamp)}</time>
    </div>
  </article>;
}

export default function CustomerChatbot({ identityKey, settings }) {
  const model = useChatbotViewModel(identityKey, settings);
  const { displayName, launcherText, subtitle } = getChatbotBranding(settings);
  const [isOpen, setIsOpen] = useState(false);
  const dialogTitleId = useId();
  const launcher = useRef(null);
  const composer = useRef(null);
  const transcript = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (isOpen) { composer.current?.focus(); wasOpen.current = true; }
    else if (wasOpen.current) { launcher.current?.focus(); wasOpen.current = false; }
  }, [isOpen]);
  useEffect(() => {
    if (isOpen && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [isOpen, model.messages, model.isLoading, model.error]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') { event.preventDefault(); setIsOpen(false); } };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  return <div className="fitpod-chatbot-root">
    {isOpen && <section role="dialog" aria-modal="false" aria-labelledby={dialogTitleId} className="fitpod-chat-window" tabIndex="-1">
      <header className="fitpod-chat-header">
        <span className="fitpod-chat-brand-icon" aria-hidden="true"><Sparkles size={20} /></span>
        <div className="fitpod-chat-brand-copy"><h2 id={dialogTitleId}>{displayName}</h2><span className="fitpod-chat-preview-status"><span aria-hidden="true" />{subtitle}</span></div>
        <div className="fitpod-chat-header-actions">
          <button type="button" className="fitpod-chat-icon-button" onClick={model.resetConversation} aria-label="Start a new conversation" title="New conversation"><Plus size={18} /></button>
          <button type="button" className="fitpod-chat-icon-button" onClick={() => setIsOpen(false)} aria-label="Minimize chat"><Minus size={19} /></button>
          <button type="button" className="fitpod-chat-icon-button" onClick={() => setIsOpen(false)} aria-label="Close chat"><X size={18} /></button>
        </div>
      </header>
      <div className="fitpod-chat-preview-banner" role="note">General guidance only. Do not share passwords, payment details, or access codes.</div>
      <div className="fitpod-chat-transcript" ref={transcript} aria-live="polite" aria-relevant="additions text" aria-busy={model.isLoading}>
        <div className="fitpod-chat-day-label">TODAY</div>
        {model.messages.map((message) => <ChatMessage key={message.id} message={message} />)}
        {model.messages.length === 1 && model.suggestions.length > 0 && <div className="fitpod-chat-suggestions">
          <p>Suggested questions</p>
          {model.suggestions.map((suggestion) => <button key={suggestion} type="button" disabled={model.isLoading} onClick={() => model.sendQuestion(suggestion)}><CircleHelp size={15} aria-hidden="true" />{suggestion}</button>)}
        </div>}
        {model.isLoading && <div className="fitpod-chat-message is-assistant" role="status" aria-label="Preparing a response"><span className="fitpod-chat-avatar" aria-hidden="true"><Bot size={17} /></span><div className="fitpod-chat-typing"><span /><span /><span /></div></div>}
        {model.error && <div className="fitpod-chat-error" role="alert"><p>{model.error}</p><button type="button" onClick={model.retry} disabled={model.isLoading}><RotateCcw size={14} />Retry</button></div>}
      </div>
      <form className="fitpod-chat-composer" onSubmit={(event) => { event.preventDefault(); model.sendQuestion(); }}>
        <label className="fitpod-chat-sr-only" htmlFor={`${dialogTitleId}-input`}>Your question</label>
        <textarea id={`${dialogTitleId}-input`} ref={composer} value={model.question} onChange={(event) => model.setQuestion(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); model.sendQuestion(); } }}
          maxLength={MAX_QUESTION_LENGTH} rows={1} placeholder="Ask a question…" aria-describedby={`${dialogTitleId}-hint ${dialogTitleId}-count`}
          aria-invalid={Boolean(model.validationError)} disabled={model.isLoading} />
        <button type="submit" className="fitpod-chat-send" aria-label="Send question" disabled={model.isLoading || !model.question.trim()}><ArrowUp size={19} /></button>
        <span id={`${dialogTitleId}-hint`} className="fitpod-chat-sr-only">Press Enter to send. Press Shift plus Enter for a new line.</span>
        <span id={`${dialogTitleId}-count`} className="fitpod-chat-char-count">{model.question.length}/{MAX_QUESTION_LENGTH}</span>
      </form>
      {model.validationError && <p className="fitpod-chat-validation" role="alert">{model.validationError}</p>}
      <footer className="fitpod-chat-footer"><LockKeyhole size={12} aria-hidden="true" />Messages are not saved as a transcript.{Object.values(model.supportContact).some(Boolean) && <span className="ml-auto truncate">{[model.supportContact.label, model.supportContact.email, model.supportContact.phone, model.supportContact.url].filter(Boolean).join(' · ')}</span>}</footer>
    </section>}
    <button ref={launcher} type="button" className="fitpod-chat-launcher" aria-label={isOpen ? `Close ${displayName}` : `Open ${displayName}`} aria-expanded={isOpen} aria-haspopup="dialog" onClick={() => setIsOpen((current) => !current)}>
      {isOpen ? <X size={21} aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}<span>{isOpen ? `Close ${displayName}` : launcherText}</span>
    </button>
  </div>;
}
