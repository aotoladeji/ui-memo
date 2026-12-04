import { CheckCircle, Clock, ArrowRight, User as UserIcon } from 'lucide-react';
import type { TrackingStatus } from '@/shared/types';

export function TrackingTimeline({ tracking }: { tracking: TrackingStatus }) {
  return (
    <div className="space-y-6 p-4">
      <div>
        <h3 className="mb-1 text-sm font-bold">Memo sent</h3>
        <p className="text-xs text-ink-soft">
          {tracking.memo.sent_at ? new Date(tracking.memo.sent_at).toLocaleString() : 'Not sent yet'}
        </p>
      </div>

      {tracking.memo.has_thru_chain && tracking.thru_chain.length > 0 && (
        <div>
          <h3 className="mb-3 text-sm font-bold">THRU chain (approval routing)</h3>
          <div className="space-y-3">
            {tracking.thru_chain.map((recipient, idx) => (
              <div
                key={recipient.user.id}
                className={`flex items-start gap-3 rounded-lg border p-3 ${
                  recipient.is_current
                    ? 'border-brand-400 bg-brand-50'
                    : recipient.status === 'forwarded'
                    ? 'border-green-200 bg-green-50'
                    : 'border-surface-line bg-surface'
                }`}
              >
                <div className="flex-shrink-0">
                  {recipient.status === 'forwarded' ? (
                    <CheckCircle size={20} className="text-green-600" />
                  ) : recipient.is_current ? (
                    <Clock size={20} className="text-brand-600" />
                  ) : (
                    <Clock size={20} className="text-ink-soft" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-ink-soft">#{idx + 1}</span>
                    <p className="font-bold text-sm">{recipient.user.name}</p>
                    {recipient.is_current && (
                      <span className="rounded bg-brand-600 px-2 py-0.5 text-xs font-bold text-white">
                        Current
                      </span>
                    )}
                  </div>
                  {recipient.user.title && (
                    <p className="text-xs text-ink-soft">{recipient.user.title}</p>
                  )}
                  <div className="mt-1 space-y-0.5 text-xs">
                    {recipient.delivered_at && (
                      <p className="text-ink-soft">
                        Delivered: {new Date(recipient.delivered_at).toLocaleString()}
                      </p>
                    )}
                    {recipient.forwarded_at && (
                      <p className="text-green-700 font-medium">
                        ✓ Forwarded: {new Date(recipient.forwarded_at).toLocaleString()}
                      </p>
                    )}
                    {recipient.status === 'awaiting' && (
                      <p className="text-ink-soft">Awaiting previous approval</p>
                    )}
                    {recipient.status === 'pending' && !recipient.forwarded_at && (
                      <p className="text-brand-600 font-medium">⏳ Pending approval</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {tracking.memo.thru_completed_at && (
            <div className="mt-3 flex items-center gap-2 text-sm text-green-700">
              <CheckCircle size={16} />
              <span className="font-medium">
                THRU chain completed on {new Date(tracking.memo.thru_completed_at).toLocaleString()}
              </span>
            </div>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-3 text-sm font-bold">TO recipients (final recipients)</h3>
        {tracking.to_recipients.length === 0 ? (
          <p className="text-sm text-ink-soft">No final recipients</p>
        ) : (
          <div className="space-y-2">
            {tracking.to_recipients.map((recipient) => (
              <div
                key={recipient.user.id}
                className={`flex items-start gap-3 rounded-lg border p-3 ${
                  recipient.status === 'read'
                    ? 'border-green-200 bg-green-50'
                    : recipient.status === 'delivered'
                    ? 'border-blue-200 bg-blue-50'
                    : 'border-surface-line bg-surface'
                }`}
              >
                <div className="flex-shrink-0">
                  {recipient.status === 'read' ? (
                    <CheckCircle size={20} className="text-green-600" />
                  ) : recipient.status === 'delivered' ? (
                    <ArrowRight size={20} className="text-blue-600" />
                  ) : (
                    <Clock size={20} className="text-ink-soft" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm">{recipient.user.name}</p>
                  {recipient.user.title && (
                    <p className="text-xs text-ink-soft">{recipient.user.title}</p>
                  )}
                  <div className="mt-1 space-y-0.5 text-xs">
                    {recipient.delivered_at ? (
                      <>
                        <p className="text-ink-soft">
                          Delivered: {new Date(recipient.delivered_at).toLocaleString()}
                        </p>
                        {recipient.read_at && (
                          <p className="text-green-700 font-medium">
                            ✓ Read: {new Date(recipient.read_at).toLocaleString()}
                          </p>
                        )}
                        {!recipient.read_at && (
                          <p className="text-blue-600 font-medium">📬 Not yet read</p>
                        )}
                      </>
                    ) : (
                      <p className="text-ink-soft">
                        {tracking.memo.has_thru_chain
                          ? 'Will be delivered when THRU chain completes'
                          : 'Pending delivery'}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
