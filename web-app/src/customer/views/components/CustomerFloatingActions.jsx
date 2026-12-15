import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Wallet, X, Send } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import authService from '../../../shared/services/auth/authService';
import useHomeViewModel from '../../viewmodels/useHomeViewModel';

const STORAGE_KEY = 'fitpod_wallet_button_position';
const BUTTON_SIZE = 48;
const EDGE_GAP = 8;
const DRAG_THRESHOLD = 5;

const readSafeArea = () => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const styles = getComputedStyle(probe);
  const insets = {
    top: parseFloat(styles.paddingTop) || 0,
    right: parseFloat(styles.paddingRight) || 0,
    bottom: parseFloat(styles.paddingBottom) || 0,
    left: parseFloat(styles.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
};

const clampPosition = (position) => {
  const safe = readSafeArea();
  return {
    x: Math.max(EDGE_GAP + safe.left, Math.min(position.x, window.innerWidth - BUTTON_SIZE - EDGE_GAP - safe.right)),
    y: Math.max(EDGE_GAP + safe.top, Math.min(position.y, window.innerHeight - BUTTON_SIZE - EDGE_GAP - safe.bottom)),
  };
};

const getInitialPosition = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return saved;
  } catch {
    // Ignore unavailable or invalid persisted positions.
  }
  return { x: EDGE_GAP, y: Math.max(EDGE_GAP, window.innerHeight - BUTTON_SIZE - 24) };
};

const CustomerFloatingActions = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [position, setPosition] = useState(() => clampPosition(getInitialPosition()));
  const [isDragging, setIsDragging] = useState(false);
  const { isChatOpen, message, setMessage, toggleChat, sendMessage } = useHomeViewModel();
  const pointer = useRef(null);
  const dragged = useRef(false);
  const isLoggedIn = Boolean(authService.getToken());
  const isAuthPage = ['/login', '/register'].includes(location.pathname);
  const showWallet = isLoggedIn && location.pathname !== '/wallet' && !isAuthPage;

  useEffect(() => {
    const handleResize = () => setPosition((current) => current && clampPosition(current));
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const persistPosition = useCallback((nextPosition) => {
    setPosition(nextPosition);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextPosition));
    } catch {
      // Position remains usable for this session if storage is unavailable.
    }
  }, []);

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: position.x, y: position.y };
    dragged.current = false;
  };

  const handlePointerMove = (event) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    const dx = event.clientX - pointer.current.startX;
    const dy = event.clientY - pointer.current.startY;
    if (Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
      dragged.current = true;
      setIsDragging(true);
      setPosition(clampPosition({ x: pointer.current.x + dx, y: pointer.current.y + dy }));
    }
  };

  const handlePointerUp = (event) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    if (dragged.current) {
      const current = clampPosition(position);
      const safe = readSafeArea();
      const left = EDGE_GAP + safe.left;
      const right = window.innerWidth - BUTTON_SIZE - EDGE_GAP - safe.right;
      persistPosition({ ...current, x: current.x - left <= right - current.x ? left : right });
    }
    pointer.current = null;
    setIsDragging(false);
  };

  const handleWalletClick = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    navigate(isLoggedIn ? '/wallet' : '/login');
  };

  if (isAuthPage) return null;

  return (
    <>
      {showWallet && (
        <button
          type="button"
          aria-label="Open my wallet"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={handleWalletClick}
          className={`fixed z-40 grid h-12 w-12 place-items-center rounded-full border border-[#B6FF00]/70 bg-[#171717] text-[#B6FF00] shadow-[0_4px_18px_rgba(0,0,0,0.55)] ${isDragging ? 'transition-none' : 'transition-[left,top] duration-300 ease-out'} hover:bg-[#B6FF00] hover:text-black`}
          style={{ left: position.x, top: position.y, touchAction: 'none' }}
        >
          <Wallet size={21} strokeWidth={1.9} />
        </button>
      )}

      <div className="fixed bottom-[max(16px,env(safe-area-inset-bottom))] right-[max(16px,env(safe-area-inset-right))] z-40 flex flex-col items-end gap-3">
        {isChatOpen && (
          <div className="mb-1 flex h-[420px] w-[min(340px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-[#303030] bg-[#171717] shadow-2xl">
            <div className="flex items-center justify-between bg-[#171717] p-5">
              <div>
                <strong className="block text-sm">FitPod Assistant</strong>
                <span className="mt-1 flex items-center gap-2 text-[11px] text-[#A0A0A0]"><span className="h-2 w-2 rounded-full bg-[#B6FF00]" />Online</span>
              </div>
              <button type="button" onClick={toggleChat} aria-label="Close chat" className="text-white hover:text-[#B6FF00]"><X size={20} /></button>
            </div>
            <div className="flex-1 p-5">
              <div className="max-w-[85%] rounded-br-xl rounded-tl-xl rounded-tr-xl bg-[#252525] p-3 text-[13px] leading-7 text-[#F2F2F2]">Hey there! 👋 Welcome to FitPod.<br />How can I help you today?</div>
              <span className="mt-3 block text-[10px] text-[#A0A0A0]">AI assistant integration coming soon.</span>
            </div>
            <form className="flex gap-2 border-t border-[#303030] p-3" onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
              <input type="text" placeholder="Type your message..." value={message} onChange={(event) => setMessage(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-[#303030] bg-[#242424] px-3 py-3 text-xs text-white outline-none placeholder:text-[#777777] focus:border-[#B6FF00]" />
              <button type="submit" aria-label="Send message" className="grid w-10 shrink-0 place-items-center rounded-lg bg-[#B6FF00] text-black transition-colors hover:bg-[#A5E600]"><Send size={18} /></button>
            </form>
          </div>
        )}
        <button type="button" onClick={toggleChat} aria-label={isChatOpen ? 'Close FitPod assistant' : 'Open FitPod assistant'} className="grid h-12 w-12 place-items-center rounded-full border border-[#B6FF00]/70 bg-[#B6FF00] text-black shadow-[0_4px_20px_rgba(0,0,0,0.55)] transition-transform duration-200 hover:scale-105">
          {isChatOpen ? <X size={23} /> : <MessageCircle size={23} />}
        </button>
      </div>
    </>
  );
};

export default CustomerFloatingActions;
