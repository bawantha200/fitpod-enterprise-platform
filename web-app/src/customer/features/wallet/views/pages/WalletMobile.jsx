import { useRef, useEffect, useState } from 'react';
import { Plus, Wallet, X } from 'lucide-react';

function MoneySheet({ children, close }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className="money-sheet" aria-label="Add Money" onClose={close}
    onClick={event => { if (event.target === dialog.current) close(); }}>
    <div>
      <button className="float-right rounded-full bg-[#252525]" aria-label="Close" onClick={close}><X /></button>
      {children}
    </div>
  </dialog>;
}

export default function WalletMobile({ name, balance, formatPrice, isLoading, messages, blocked,
  topup, history, isReviewing, loadWallet }) {
  const [adding, setAdding] = useState(false);
  return <div className="phone-wallet">
    <h1>Your wallet.</h1>
    <p>{name}, everything in one place.</p>
    <section className="phone-balance">
      <h2>AVAILABLE BALANCE <Wallet size={22} strokeWidth={1.8} /></h2>
      <strong style={{ overflowWrap: 'anywhere' }} className={!isLoading && balance == null ? 'unavailable' : undefined}>{isLoading ? 'Loading…' : balance == null ? 'Balance unavailable' : formatPrice(balance)}</strong>
      <small>LKR</small>
    </section>
    {messages}
    {topup && <button disabled={blocked} className="phone-add disabled:opacity-50" onClick={() => setAdding(true)}>Add Money <Plus size={18} /></button>}
    {topup && adding && !blocked && !isReviewing && <MoneySheet close={() => setAdding(false)}>
      <div onSubmit={() => setAdding(false)}>{topup}</div>
    </MoneySheet>}
    {history}
    {!isLoading && <footer>Wallet balance is updated after PayHere confirms a payment.<br />
      <button disabled={isLoading} onClick={loadWallet}>Refresh wallet</button>
    </footer>}
  </div>;
}
