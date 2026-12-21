/**
 * OrderStatusTracker.jsx  (View component)
 * The Received / Preparing / Ready row on the tracking page (as in
 * Figma). Done steps are lime with a tick, the current step is lime with
 * its icon, and the steps to come are grey.
 *   steps - from getTrackerSteps(order)
 */
import { Check, Coffee, ShoppingBag } from 'lucide-react';

const STEP_ICONS = { received: Check, preparing: Coffee, ready: ShoppingBag };

export default function OrderStatusTracker({ steps }) {
  return (
    <ol className="mt-5 flex justify-between">
      {steps.map((step) => {
        const Icon = step.state === 'done' ? Check : STEP_ICONS[step.key];
        const active = step.state !== 'upcoming';
        return (
          <li
            key={step.key}
            className="flex flex-1 flex-col items-center"
            aria-label={`${step.label}: ${step.state === 'done' ? 'done' : step.state === 'current' ? 'now' : 'not yet'}. ${step.caption}`}
          >
            <span className={`flex h-10 w-10 items-center justify-center rounded-full ${active ? 'bg-[#b6ff00] text-black' : 'bg-[#252525] text-[#a0a0a0]'}`}>
              <Icon size={20} strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className={`mt-2 text-xs ${step.state === 'current' ? 'font-bold text-white' : step.state === 'done' ? 'font-medium text-white' : 'text-[#a0a0a0]'}`}>
              {step.label}
            </span>
            <span className="mt-1 text-center text-[10px] text-[#777777]">{step.caption}</span>
          </li>
        );
      })}
    </ol>
  );
}
