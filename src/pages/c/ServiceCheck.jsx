import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { Copy, HandHeart, Pencil, QrCode, RefreshCw, Settings, Trash2, UserPlus, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, appUrl, ATTENDED, copyText, fmtDate, STATUS, STATUS_ORDER, statusCounts, statusLabel, useApi } from '../../lib.js';
import { Button, ErrorBox, FilterChips, IconButton, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';
import { ServiceModal } from './Attendance.jsx';
import { MemberPrayerModal, PrayerSheetModal } from './Prayers.jsx';

// A tap: 출석 → 출석+셀 → 결석 → 출석 … (an old 지각·온라인 goes on as 출석). A long press also picks 셀 모임만.
const NEXT = { undefined: 'present', present: 'both', both: 'absent', absent: 'present', late: 'both', online: 'both', cell: 'absent' };

export default function ServiceCheck() {
  const { sid } = useParams();
  const { base, me, cellLabel, community } = useCommunity();
  const navigate = useNavigate();
  const { data, error, loading, reload, setData } = useApi(`${base}/services/${sid}`);
  const { data: cells } = useApi(`${base}/cells`);
  const [filter, setFilter] = useState(null);
  const [menuFor, setMenuFor] = useState(null);
  const [prayerFor, setPrayerFor] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [guestName, setGuestName] = useState('');

  // 조직도 칸 (회장단, 총무단 …) with people in them: someone in a 칸 is checked there, not in their 셀.
  const units = useMemo(() => (data?.units || []).filter((u) => data.members.some((m) => m.unit_id === u.id)), [data]);
  const inCell = (m, cellId) => m.unit_id == null && m.cell_id === cellId;

  useEffect(() => {
    if (filter !== null || !data) return;
    if (me.isAdmin || me.isPastor) return setFilter('all');
    // Others start at what they look after: all of it when it is more than one 칸·셀.
    const own = data.editableUnitIds === 'all' ? units : units.filter((u) => data.editableUnitIds.includes(u.id)); // 칸 I may mark (the rest I only look at)
    const mine = own.length + (me.leaderCellIds.length ? 1 : 0);
    if (mine > 1 || (own.length === 0 && me.leaderCellIds.length > 1)) return setFilter('all');
    setFilter(own.length ? `u${own[0].id}` : (me.leaderCellIds[0] ?? 'all'));
  }, [data, filter, me, units]);

  const editable = (m) =>
    m.unit_id != null
      ? data?.editableUnitIds === 'all' || !!data?.editableUnitIds?.includes(m.unit_id)
      : data?.editableCellIds === 'all' || (m.cell_id != null && !!data?.editableCellIds?.includes(m.cell_id));

  const visible = useMemo(() => {
    if (!data) return [];
    if (filter === 'all' || filter === null) return data.members;
    if (filter === 'none') return data.members.filter((m) => m.unit_id == null && m.cell_id == null);
    if (typeof filter === 'string' && filter.startsWith('u')) return data.members.filter((m) => m.unit_id === Number(filter.slice(1)));
    return data.members.filter((m) => inCell(m, filter));
  }, [data, filter]);

  // 셀 with their 교구 (1교구 사랑셀), 교구 by 교구, when the community has 교구.
  const withGroup = !!community.group_label;
  const cellTitle = (c) => (withGroup && c.group_name ? `${c.group_name} ${c.name}` : c.name);
  const orderedCells = useMemo(
    () => [...(cells || [])].sort((a, b) => (withGroup ? (a.group_name || '힣').localeCompare(b.group_name || '힣', 'ko', { numeric: true }) : 0)),
    [cells, withGroup],
  );

  const groups = useMemo(() => {
    if (filter !== 'all' || !cells) return [{ key: 'flat', title: null, members: typeof filter === 'number' ? [...visible].sort((a, b) => roleRank(a) - roleRank(b)) : visible }];
    const mineIds = new Set(data.myCellIds || []);
    const cellGroup = (c) => ({ key: c.id, title: `${mineIds.has(c.id) ? '내 셀 · ' : ''}${cellTitle(c)}`, members: visible.filter((m) => inCell(m, c.id)).sort((a, b) => roleRank(a) - roleRank(b)) });
    // 내 셀 (the ones I lead) first, then the 칸, then the other 셀.
    const out = [
      ...orderedCells.filter((c) => mineIds.has(c.id)).map(cellGroup),
      ...units.map((u) => ({ key: `u${u.id}`, title: u.name, members: visible.filter((m) => m.unit_id === u.id) })),
      ...orderedCells.filter((c) => !mineIds.has(c.id)).map(cellGroup),
    ].filter((g) => g.members.length);
    const none = visible.filter((m) => m.unit_id == null && (m.cell_id == null || !cells.some((c) => c.id === m.cell_id)));
    if (none.length) out.push({ key: 'none', title: `${cellLabel} 미배정`, members: none });
    return out;
  }, [cells, orderedCells, units, visible, filter, cellLabel, data]);

  if (loading && !data) return <Loading />;
  if (error && !data)
    return (
      <div className="page">
        <ErrorBox error={error} onRetry={reload} />
      </div>
    );

  const { service, records, guests } = data;
  const counts = { ...statusCounts(), none: 0 };
  for (const m of visible) counts[records[m.id]?.status || 'none']++;
  const attended = counts.present + counts.both + counts.late + counts.online;
  const total = visible.length;

  const setStatus = async (memberIds, status) => {
    const prev = data.records;
    const nextRecords = { ...prev };
    for (const id of memberIds) {
      if (status) nextRecords[id] = { ...(prev[id] || {}), status, method: 'manual' };
      else delete nextRecords[id];
    }
    setData((d) => ({ ...d, records: nextRecords }));
    try {
      if (memberIds.length === 1) await api(`${base}/services/${sid}/attendance/${memberIds[0]}`, { method: 'PUT', body: { status } });
      else await api(`${base}/services/${sid}/attendance`, { method: 'PUT', body: { member_ids: memberIds, status } });
    } catch (e) {
      setData((d) => ({ ...d, records: prev }));
      toast(e.message, 'error');
    }
  };

  const markRest = async (status) => {
    const ids = visible.filter((m) => editable(m) && !records[m.id]).map((m) => m.id);
    if (!ids.length) return toast('체크하지 않은 인원이 없어요');
    if (!(await confirmDialog(`체크하지 않은 ${ids.length}명을 ${STATUS[status].label} 처리할까요?`))) return;
    setStatus(ids, status);
  };

  const addGuest = async (e) => {
    e.preventDefault();
    if (!guestName.trim()) return;
    try {
      const g = await api(`${base}/services/${sid}/guests`, { method: 'POST', body: { name: guestName } });
      setData((d) => ({ ...d, guests: [...d.guests, g] }));
      setGuestName('');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const removeGuest = async (g) => {
    await api(`${base}/services/${sid}/guests/${g.id}`, { method: 'DELETE' });
    setData((d) => ({ ...d, guests: d.guests.filter((x) => x.id !== g.id) }));
  };

  const copyReport = async () => {
    const all = data.members;
    const lines = [`[${service.title}] ${fmtDate(service.date)}`];
    const allCounts = statusCounts();
    for (const m of all) if (records[m.id]) allCounts[records[m.id].status]++;
    const att = allCounts.present + allCounts.both + allCounts.late + allCounts.online;
    const meet = allCounts.both + allCounts.cell;
    const extra = meet ? `${cellLabel} 모임 ${meet}명` : '';
    lines.push(`출석 ${att}명${extra ? ` / ${extra}` : ''} / 결석 ${allCounts.absent}명${guests.length ? ` / 새 얼굴 ${guests.length}명` : ''}`);
    const groupsAll = [
      ...units.map((u) => ({ title: u.name, members: all.filter((m) => m.unit_id === u.id) })),
      ...orderedCells.map((c) => ({ title: cellTitle(c), members: all.filter((m) => inCell(m, c.id)) })),
      { title: `${cellLabel} 미배정`, members: all.filter((m) => m.unit_id == null && m.cell_id == null) },
    ].filter((g) => g.members.length);
    for (const g of groupsAll) {
      const came = g.members.filter((m) => ATTENDED.has(records[m.id]?.status));
      const absent = g.members.filter((m) => !ATTENDED.has(records[m.id]?.status));
      lines.push('', `■ ${g.title} (${came.length}/${g.members.length})`);
      if (came.length) lines.push(`출석: ${came.map((m) => m.name).join(', ')}`);
      if (absent.length) lines.push(`미출석: ${absent.map((m) => m.name).join(', ')}`);
    }
    if (guests.length) lines.push('', `새 얼굴: ${guests.map((g) => g.name).join(', ')}`);
    await copyText(lines.join('\n'));
    toast('보고용 텍스트를 복사했어요');
  };

  const remove = async () => {
    if (!(await confirmDialog('이 예배와 출석 기록을 삭제할까요?', { danger: true, okText: '삭제', detail: '삭제하면 되돌릴 수 없어요.' }))) return;
    await api(`${base}/services/${sid}`, { method: 'DELETE' });
    toast('삭제했어요');
    navigate(`${base}/attendance`, { replace: true });
  };

  // 관리자·교역자 see everyone; other leaders only the 셀 they manage (the server sends no one else).
  const seesAll = me.isAdmin || me.isPastor;
  const myCells = orderedCells.filter((c) => (seesAll || me.leaderCellIds.includes(c.id)) && data.members.some((m) => inCell(m, c.id)));
  const cellChips = [
    ...(seesAll ? [{ value: 'all', label: '전체' }] : units.length + myCells.length > 1 ? [{ value: 'all', label: '담당 전체' }] : []),
    ...units.map((u) => ({ value: `u${u.id}`, label: seesAll || data.editableUnitIds === 'all' || data.editableUnitIds?.includes(u.id) ? u.name : `${u.name} · 보기` })),
    ...myCells.map((c) => ({ value: c.id, label: c.name, group: community.group_label ? c.group_name || null : null })),
    ...(seesAll && data.members.some((m) => m.unit_id == null && m.cell_id == null) ? [{ value: 'none', label: '미배정' }] : []),
  ];

  return (
    <div className="page">
      <PageHeader
        back={`${base}/attendance`}
        title={service.title}
        sub={`${fmtDate(service.date, { year: true })}${service.time ? ` · ${service.time}` : ''}${service.memo ? ` · ${service.memo}` : ''}`}
        actions={
          <>
            {me.isAdmin && (
              <Button size="sm" variant="soft" icon={QrCode} onClick={() => setQrOpen(true)}>
                QR 출석
              </Button>
            )}
            {seesAll && (
              <Button size="sm" variant="soft" icon={HandHeart} onClick={() => setSheetOpen(true)}>
                기도제목
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={Copy} onClick={copyReport}>
              보고 복사
            </Button>
            {me.isAdmin && <IconButton icon={Settings} label="예배 설정" onClick={() => setMoreOpen(true)} />}
          </>
        }
      />

      <div className="check-summary">
        <FilterChips label={`${cellLabel}로 보기`} value={filter} onChange={setFilter} options={cellChips} />
        <div className="summary-bar" aria-hidden="true">
          {Object.keys(STATUS).map((st) => (
            <span key={st} style={{ width: total ? `${(counts[st] / total) * 100}%` : 0, background: STATUS[st].color }} />
          ))}
        </div>
        <div className="row between wrap gap-8">
          <div className="stat-chips">
            <span className="stat-chip strong" style={{ fontSize: 14, color: 'var(--text)' }}>
              출석 {attended} / {total}
            </span>
            {Object.keys(STATUS)
              .filter((s) => s !== 'present' && counts[s])
              .map((s) => (
                <span key={s} className="stat-chip">
                  <span className="dot" style={{ background: STATUS[s].color }} />
                  {statusLabel(s, cellLabel)} {counts[s]}
                </span>
              ))}
            {counts.none > 0 && <span className="stat-chip muted">미체크 {counts.none}</span>}
          </div>
          {counts.none > 0 && (
            <div className="row gap-6">
              <Button size="sm" variant="ghost" onClick={() => markRest('present')}>
                나머지 출석
              </Button>
              <Button size="sm" variant="ghost" onClick={() => markRest('absent')}>
                나머지 결석
              </Button>
            </div>
          )}
        </div>
      </div>

      <p className="muted small mb-12">
        이름을 누를 때마다 출석 → 출석+{cellLabel} → 결석 순으로 바뀌고, 길게 누르면 {cellLabel} 모임만도 고를 수 있어요.
      </p>

      {!data.members.length && <p className="muted">명부에 등록된 구성원이 없어요. 명부에서 먼저 구성원을 추가해 주세요.</p>}

      {groups.map((g) => (
        <div key={g.key}>
          {g.title && (
            <div className="cell-group-title">
              {g.title}
              <span className="muted small">
                {g.members.filter((m) => ATTENDED.has(records[m.id]?.status)).length}/{g.members.length}
              </span>
              <span className="grow" />
            </div>
          )}
          <div className="name-grid">
            {g.members.map((m) => (
              <NameCard
                key={m.id}
                member={m}
                record={records[m.id]}
                disabled={!editable(m)}
                cellLabel={cellLabel}
                onTap={() => setStatus([m.id], NEXT[records[m.id]?.status])}
                onMenu={() => setMenuFor(m)}
              />
            ))}
          </div>
        </div>
      ))}

      <div className="section-title">
        <h2>미등록 출석자 · 새 얼굴</h2>
      </div>
      <div className="card">
        <form onSubmit={addGuest} className="row gap-8">
          <input className="input" placeholder="이름을 입력하고 추가" value={guestName} onChange={(e) => setGuestName(e.target.value)} maxLength={40} />
          <Button type="submit" icon={UserPlus} variant="secondary">
            추가
          </Button>
        </form>
        {guests.length > 0 && (
          <div className="chips wrap mt-12">
            {guests.map((g) => (
              <span key={g.id} className="chip row gap-4">
                {g.name}
                <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={`${g.name} 삭제`} onClick={() => removeGuest(g)}>
                  <X size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {menuFor && (
        <Modal title={menuFor.name} onClose={() => setMenuFor(null)} small>
          <div className="status-options">
            {STATUS_ORDER.map((st) => (
              <button
                key={st}
                className={`status-opt ${records[menuFor.id]?.status === st ? 'active' : ''}`}
                onClick={() => {
                  setStatus([menuFor.id], st);
                  setMenuFor(null);
                }}
              >
                <span className="dot" style={{ background: STATUS[st].color }} />
                {statusLabel(st, cellLabel)}
              </button>
            ))}
            <button
              className="status-opt"
              onClick={() => {
                setStatus([menuFor.id], null);
                setMenuFor(null);
              }}
            >
              <span className="dot" style={{ background: 'var(--st-none)' }} />
              체크 해제
            </button>
            <button
              className="status-opt status-prayer"
              onClick={() => {
                setPrayerFor(menuFor);
                setMenuFor(null);
              }}
            >
              <HandHeart size={16} />
              기도제목
            </button>
          </div>
        </Modal>
      )}
      {sheetOpen && (
        <PrayerSheetModal
          onClose={() => setSheetOpen(false)}
          groups={[
            ...units.map((u) => ({ key: `u${u.id}`, title: u.name, members: data.members.filter((m) => m.unit_id === u.id) })),
            ...orderedCells.map((c) => ({ key: c.id, title: cellTitle(c), members: data.members.filter((m) => inCell(m, c.id)) })),
            { key: 'none', title: `${cellLabel} 미배정`, members: data.members.filter((m) => m.unit_id == null && !orderedCells.some((c) => c.id === m.cell_id)) },
          ].filter((g) => g.members.length)}
        />
      )}
      {prayerFor && <MemberPrayerModal member={prayerFor} onClose={() => setPrayerFor(null)} />}
      {qrOpen && <QrModal service={service} onClose={() => setQrOpen(false)} onChange={(s) => setData((d) => ({ ...d, service: s }))} />}
      {moreOpen && (
        <Modal title="예배 설정" small onClose={() => setMoreOpen(false)}>
          <div style={{ display: "grid", gap: 8 }}>
            <Button
              variant="secondary"
              icon={Pencil}
              onClick={() => {
                setMoreOpen(false);
                setEditOpen(true);
              }}
            >
              예배 수정
            </Button>
            <Button
              variant="danger"
              icon={Trash2}
              onClick={() => {
                setMoreOpen(false);
                remove();
              }}
            >
              예배 삭제
            </Button>
          </div>
        </Modal>
      )}
      {editOpen && <ServiceModal service={service} onClose={() => setEditOpen(false)} onSaved={(s) => setData((d) => ({ ...d, service: s }))} />}
    </div>
  );
}

// 셀장, then 부셀장, then 셀원 within a 셀.
const roleRank = (m) => (m.role === 'leader' ? 0 : m.role === 'deputy' ? 1 : 2);

function NameCard({ member, record, disabled, cellLabel, onTap, onMenu }) {
  const timer = useRef(null);
  const longPressed = useRef(false);
  const st = record?.status;
  const start = () => {
    longPressed.current = false;
    timer.current = setTimeout(() => {
      longPressed.current = true;
      navigator.vibrate?.(15);
      onMenu();
    }, 450);
  };
  const cancel = () => clearTimeout(timer.current);
  return (
    <button
      className="name-card"
      data-st={st || 'none'}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
        if (!longPressed.current) onMenu();
        longPressed.current = true;
      }}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        onTap();
      }}
      title={disabled ? '담당 셀이 아니에요' : '눌러서 출석 · 길게 눌러 상태 선택'}
    >
      {record?.method === 'qr' && <span className="qr-tag">QR</span>}
      <span className="nm">
        {member.name}
        {member.role && member.unit_id == null && <span className={`role-tag role-${member.role}`}>{member.role === 'leader' ? `${cellLabel}장` : `부${cellLabel}장`}</span>}
      </span>
      <span className="st">{st ? statusLabel(st, cellLabel) : member.position || ' '}</span>
    </button>
  );
}

function QrModal({ service, onClose, onChange }) {
  const { base } = useCommunity();
  const [img, setImg] = useState(null);
  const url = appUrl(`/checkin/${service.checkin_token}`);
  useEffect(() => {
    QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setImg);
  }, [url]);
  const update = async (body) => {
    const s = await api(`${base}/services/${service.id}/checkin`, { method: 'POST', body });
    onChange(s);
  };
  return (
    <Modal title="QR 출석" onClose={onClose}>
      <div className="qr-wrap">
        <p className="muted">구성원이 휴대폰 카메라로 QR을 찍으면 본인 이름으로 출석이 기록돼요.</p>
        {img && <img src={img} alt="QR 출석 코드" style={{ opacity: service.checkin_open ? 1 : 0.25 }} />}
        <p className="small muted" style={{ wordBreak: 'break-all' }}>
          {url}
        </p>
        <div className="row gap-8 wrap" style={{ justifyContent: 'center' }}>
          <Button
            size="sm"
            variant="secondary"
            icon={Copy}
            onClick={async () => {
              await copyText(url);
              toast('출석 링크를 복사했어요');
            }}
          >
            링크 복사
          </Button>
          <Button size="sm" variant={service.checkin_open ? 'secondary' : 'primary'} onClick={() => update({ open: !service.checkin_open })}>
            {service.checkin_open ? 'QR 출석 닫기' : 'QR 출석 열기'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={RefreshCw}
            onClick={async () => {
              if (await confirmDialog('새 QR 코드를 만들까요?', { detail: '이전 QR 코드는 더 이상 쓸 수 없어요.' })) update({ regenerate: true });
            }}
          >
            새 QR
          </Button>
        </div>
        <p className="muted small">QR 출석은 예배 당일에만 받을 수 있어요.</p>
      </div>
    </Modal>
  );
}
