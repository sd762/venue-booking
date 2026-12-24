import { roomLabel, useApp } from './context';
import { DetailFields, TimeFields } from './BookingFields';
import { Dialog } from './Dialog';
import { useBookingForm, type BookingDraft } from './useBookingForm';

/** 快速預約與修改預約的視窗 */
export function BookingDialog({ draft, onClose }: { draft: BookingDraft; onClose(): void }) {
  const { rooms } = useApp();
  const f = useBookingForm(draft, onClose);
  return (
    <Dialog kicker={f.editing ? '編輯預約' : '建立預約'} title={f.room ? roomLabel(f.room) : '選擇空間'} color={f.room?.color} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void f.submit(); }}>
        <div className="dialog-body form">
          <label className="wide">空間
            <select value={f.form.roomId} onChange={(e) => f.set({ roomId: e.target.value })}>
              {!f.form.roomId && <option value="">請選擇空間</option>}
              {rooms.filter((r) => r.active || r.id === draft.roomId).map((r) => (
                <option key={r.id} value={r.id}>{roomLabel(r)}（{r.floor}，{r.capacity} 人）{f.single && f.slots[0] && f.clash(r.id, f.slots[0]) ? '已被占用' : ''}</option>
              ))}
            </select>
          </label>
          {f.room?.usage_note && <p className="hint wide">{f.room.usage_note}</p>}
          <DetailFields f={f} focus />
          <TimeFields f={f} />
          {f.editing && f.seriesSize > 1 && (
            <p className="hint wide">空間和時間只改這一場；主題、受邀者、說明和是否公開會套用到整個系列。</p>
          )}
        </div>
        <footer className="dialog-foot">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit" className="primary" disabled={!f.ready}>
            {f.busy ? '處理中…' : f.editing ? '儲存' : f.single ? '確認預約' : `預約 ${f.chosen.length} 場`}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
