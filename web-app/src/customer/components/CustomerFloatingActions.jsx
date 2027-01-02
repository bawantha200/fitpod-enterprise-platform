import { useCallback, useEffect, useRef, useState } from 'react';
import { Wallet } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import useCustomerSession from '../auth/useCustomerSession';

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
  const pointer = useRef(null);
  const dragged = useRef(false);
  const isLoggedIn = useCustomerSession().status === 'authenticated';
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
    </>
  );
};

export default CustomerFloatingActions;
