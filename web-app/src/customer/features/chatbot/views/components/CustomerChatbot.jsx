import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, Bot, CircleHelp, LockKeyhole, MessageCircle, Minus, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import useChatbotViewModel from '../../viewmodels/useChatbotViewModel';
import {
  avoidChatbotLauncherOverlap,
  CHATBOT_LAUNCHER_DRAG_THRESHOLD,
  CHATBOT_LAUNCHER_POSITION_KEY,
  clampChatbotLauncherPosition,
  defaultChatbotLauncherPosition,
  getChatbotBranding,
  hasChatbotLauncherDragExceededThreshold,
  MAX_QUESTION_LENGTH,
  parseChatbotLauncherPositionPreference,
  snapChatbotLauncherToEdge,
} from '../../models/chatbotModel';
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

function AgeConfirmation({ loading, error, onConfirm, onCancel }) {
  const [checked, setChecked] = useState(false);
  const id = useId();
  return <div className="fitpod-chat-age-gate" role="group" aria-labelledby={`${id}-title`}>
    <div className="fitpod-chat-age-icon" aria-hidden="true"><LockKeyhole size={22} /></div>
    <h3 id={`${id}-title`}>Age Confirmation</h3>
    <p>You must be 18 years of age or older to use the FitPod AI Assistant.</p>
    <label className="fitpod-chat-age-check" htmlFor={`${id}-confirm`}>
      <input id={`${id}-confirm`} type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
      <span>I confirm that I am 18 years of age or older.</span>
    </label>
    {error && <p className="fitpod-chat-age-error" role="alert">{error}</p>}
    <div className="fitpod-chat-age-actions">
      <button type="button" className="fitpod-chat-age-continue" disabled={!checked || loading} onClick={onConfirm}>
        {loading ? 'Confirming…' : 'Confirm & Continue'}
      </button>
      <button type="button" className="fitpod-chat-age-cancel" disabled={loading} onClick={onCancel}>Cancel</button>
    </div>
  </div>;
}

export default function CustomerChatbot({ identityKey, settings }) {
  const model = useChatbotViewModel(identityKey, settings);
  const { displayName, launcherText, subtitle } = getChatbotBranding(settings);
  const [isOpen, setIsOpen] = useState(false);
  const closeChat = () => {
    model.resetConversation();
    setIsOpen(false);
  };
  const [isDragging, setIsDragging] = useState(false);
  const [position, setPosition] = useState(null);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [launcherSize, setLauncherSize] = useState({ width: 0, height: 0 });
  const dialogTitleId = useId();
  const launcher = useRef(null);
  const panel = useRef(null);
  const positionRef = useRef(null);
  const pointer = useRef(null);
  const dragged = useRef(false);
  const suppressClick = useRef(false);
  const composer = useRef(null);
  const transcript = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (isOpen) { composer.current?.focus(); wasOpen.current = true; }
    else if (wasOpen.current) { launcher.current?.focus(); wasOpen.current = false; }
  }, [isOpen]);

  const readInsets = useCallback(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(probe);
    const style = window.getComputedStyle(probe);
    const insets = { top: parseFloat(style.paddingTop) || 0, right: parseFloat(style.paddingRight) || 0,
      bottom: parseFloat(style.paddingBottom) || 0, left: parseFloat(style.paddingLeft) || 0 };
    probe.remove();
    return insets;
  }, []);
  const getLauncherBounds = useCallback((rect = launcher.current?.getBoundingClientRect()) => ({
    width: window.innerWidth,
    height: window.innerHeight,
    buttonWidth: rect?.width || launcher.current?.offsetWidth || 160,
    buttonHeight: rect?.height || launcher.current?.offsetHeight || 54,
    insets: readInsets(),
    gap: 16,
  }), [readInsets]);
  const avoidWallet = useCallback((candidate, bounds) => {
    const wallet = document.querySelector('[aria-label="Open my wallet"]');
    return avoidChatbotLauncherOverlap(candidate, bounds, wallet?.getBoundingClientRect());
  }, []);
  const updatePosition = useCallback((candidate, bounds = getLauncherBounds()) => {
    const next = avoidWallet(clampChatbotLauncherPosition(candidate, bounds), bounds);
    positionRef.current = next;
    setPosition(next);
    return next;
  }, [avoidWallet, getLauncherBounds]);

  useLayoutEffect(() => {
    const applyInitialPosition = () => {
      const bounds = getLauncherBounds();
      let saved;
      try { saved = parseChatbotLauncherPositionPreference(window.localStorage.getItem(CHATBOT_LAUNCHER_POSITION_KEY), bounds); }
      catch { /* Use the default position when storage is unavailable. */ }
      updatePosition(saved || defaultChatbotLauncherPosition(bounds), bounds);
      setLauncherSize({ width: bounds.buttonWidth, height: bounds.buttonHeight });
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    applyInitialPosition();
    const handleResize = () => {
      const bounds = getLauncherBounds();
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      updatePosition(positionRef.current || defaultChatbotLauncherPosition(bounds), bounds);
      setLauncherSize({ width: bounds.buttonWidth, height: bounds.buttonHeight });
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    const resizeObserver = typeof ResizeObserver === 'function' && launcher.current
      ? new ResizeObserver(() => handleResize()) : null;
    if (resizeObserver && launcher.current) resizeObserver.observe(launcher.current);
    let walletNode = null;
    let walletObserver = null;
    const attachWalletObserver = () => {
      const wallet = document.querySelector('[aria-label="Open my wallet"]');
      if (wallet === walletNode || typeof MutationObserver !== 'function') return;
      walletObserver?.disconnect();
      walletNode = wallet;
      walletObserver = wallet ? new MutationObserver(() => {
        const bounds = getLauncherBounds();
        updatePosition(positionRef.current || defaultChatbotLauncherPosition(bounds), bounds);
      }) : null;
      if (walletObserver && wallet) walletObserver.observe(wallet, { attributes: true, attributeFilter: ['style'] });
      if (wallet) {
        const bounds = getLauncherBounds();
        updatePosition(positionRef.current || defaultChatbotLauncherPosition(bounds), bounds);
      }
    };
    attachWalletObserver();
    const walletPresenceObserver = typeof MutationObserver === 'function' ? new MutationObserver(attachWalletObserver) : null;
    if (walletPresenceObserver) walletPresenceObserver.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      resizeObserver?.disconnect();
      walletObserver?.disconnect();
      walletPresenceObserver?.disconnect();
    };
  }, [getLauncherBounds, launcherText, updatePosition]);

  useLayoutEffect(() => {
    if (!isOpen || !panel.current) return;
    if (viewport.width <= 600) {
      panel.current.style.removeProperty('left');
      panel.current.style.removeProperty('top');
      panel.current.style.removeProperty('right');
      panel.current.style.removeProperty('bottom');
      return;
    }
    if (!launcher.current) return;
    const trigger = launcher.current.getBoundingClientRect();
    const chat = panel.current.getBoundingClientRect();
    const margin = 16;
    const left = Math.max(margin, Math.min(trigger.right - chat.width, viewport.width - chat.width - margin));
    const above = trigger.top - chat.height - 12;
    const below = trigger.bottom + 12;
    const top = above >= margin ? above : Math.min(below, viewport.height - chat.height - margin);
    panel.current.style.left = `${left}px`;
    panel.current.style.top = `${Math.max(margin, top)}px`;
    panel.current.style.right = 'auto';
    panel.current.style.bottom = 'auto';
  }, [isOpen, position, viewport, launcherSize, launcherText]);

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const bounds = getLauncherBounds();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointer.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY,
      origin: positionRef.current || defaultChatbotLauncherPosition(bounds) };
    dragged.current = false;
  };
  const handlePointerMove = (event) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    const dx = event.clientX - pointer.current.startX;
    const dy = event.clientY - pointer.current.startY;
    if (!hasChatbotLauncherDragExceededThreshold(dx, dy, CHATBOT_LAUNCHER_DRAG_THRESHOLD)) return;
    dragged.current = true;
    setIsDragging(true);
    const bounds = getLauncherBounds();
    updatePosition({ x: pointer.current.origin.x + dx, y: pointer.current.origin.y + dy }, bounds);
  };
  const handlePointerUp = (event) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    if (dragged.current) {
      const bounds = getLauncherBounds();
      const next = avoidWallet(snapChatbotLauncherToEdge(positionRef.current || pointer.current.origin, bounds), bounds);
      updatePosition(next, bounds);
      try { window.localStorage.setItem(CHATBOT_LAUNCHER_POSITION_KEY, JSON.stringify(next)); } catch { /* In-memory position remains available. */ }
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 0);
    }
    pointer.current = null;
    setIsDragging(false);
  };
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
    {isOpen && <section ref={panel} role="dialog" aria-modal="false" aria-labelledby={dialogTitleId} className="fitpod-chat-window" tabIndex="-1">
      <header className="fitpod-chat-header">
        <span className="fitpod-chat-brand-icon" aria-hidden="true"><Sparkles size={20} /></span>
        <div className="fitpod-chat-brand-copy"><h2 id={dialogTitleId}>{displayName}</h2><span className="fitpod-chat-preview-status"><span aria-hidden="true" />{subtitle}</span></div>
        <div className="fitpod-chat-header-actions">
          {model.ageConfirmed && <button type="button" className="fitpod-chat-icon-button" onClick={model.resetConversation} aria-label="Start a new conversation" title="New conversation"><Plus size={18} /></button>}
          <button type="button" className="fitpod-chat-icon-button" onClick={() => setIsOpen(false)} aria-label="Minimize chat"><Minus size={19} /></button>
          <button type="button" className="fitpod-chat-icon-button" onClick={closeChat} aria-label="Close chat"><X size={18} /></button>
        </div>
      </header>
      <div className="fitpod-chat-preview-banner" role="note">
        FitPod Assistant uses AI to answer general questions using approved information. Supported topics may be processed by an external AI provider. Please do not share passwords, payment details, booking identifiers, or personal information.
      </div>
      {!model.ageConfirmed ? <AgeConfirmation loading={model.isConfirmingAge} error={model.ageError}
        onConfirm={model.confirmAge} onCancel={() => { model.clearAgeConfirmation(); setIsOpen(false); }} /> : <>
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
      </>}
    </section>}
    <button ref={launcher} type="button" className={`fitpod-chat-launcher${isDragging ? ' is-dragging' : ''}`}
      style={position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}
      aria-label={isOpen ? `Close ${displayName}` : `Open ${displayName}`} aria-expanded={isOpen} aria-haspopup="dialog"
      onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}
      onClick={(event) => { if (suppressClick.current) { event.preventDefault(); suppressClick.current = false; return; } if (isOpen) closeChat(); else setIsOpen(true); }}>
      {isOpen ? <X size={21} aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}<span>{isOpen ? `Close ${displayName}` : launcherText}</span>
    </button>
  </div>;
}
