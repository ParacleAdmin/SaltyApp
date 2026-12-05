import { fmtDate } from '../lib.js';

/** Read-only rendering of a bulletin, used by the public page and the editor preview. */
export default function BulletinView({ bulletin, community }) {
  const blocks = bulletin.blocks || [];
  return (
    <article className="bulletin-paper">
      <header className="bulletin-cover">
        <small>{[community?.church_name, community?.name].filter(Boolean).join(' · ')}</small>
        <h1>{bulletin.title || '예배'}</h1>
        <p>{fmtDate(bulletin.date, { year: true })}</p>
      </header>
      {blocks.map((b) => (
        <Block key={b.id} b={b} />
      ))}
      {!blocks.length && <div className="b-block muted center">아직 내용이 없어요.</div>}
    </article>
  );
}

function Block({ b }) {
  switch (b.type) {
    case 'sermon':
      if (!b.sermonTitle && !b.preacher && !b.reference) return null;
      return (
        <section className="b-block">
          <h3>{b.title || '말씀'}</h3>
          {b.sermonTitle && <p className="b-sermon-title">{b.sermonTitle}</p>}
          <p className="muted mt-4">{[b.reference, b.preacher].filter(Boolean).join(' · ')}</p>
        </section>
      );
    case 'scripture':
      if (!b.reference && !b.text) return null;
      return (
        <section className="b-block">
          <h3>{b.title || '본문 말씀'}</h3>
          {b.reference && <p className="strong mb-12">{b.reference}</p>}
          {b.text && <p className="scripture">{b.text}</p>}
        </section>
      );
    case 'order': {
      const items = (b.items || []).filter((i) => i.label);
      if (!items.length) return null;
      return (
        <section className="b-block">
          <h3>{b.title || '예배 순서'}</h3>
          <div className="b-order">
            {items.map((i, idx) => (
              <div className="b-order-row" key={idx}>
                <span className="lbl">{i.label}</span>
                <span className="fill" />
                <span className="who">{i.person || ''}</span>
              </div>
            ))}
          </div>
        </section>
      );
    }
    case 'songs': {
      const items = (b.items || []).filter((i) => i.title);
      if (!items.length) return null;
      return (
        <section className="b-block">
          <h3>{b.title || '찬양 콘티'}</h3>
          <ol className="b-songs">
            {items.map((i, idx) => (
              <li key={idx}>
                <span className="strong">{i.title}</span>
                {i.key && <span className="key">{i.key}</span>}
                {i.note && <div className="muted small">{i.note}</div>}
              </li>
            ))}
          </ol>
        </section>
      );
    }
    case 'notice': {
      const items = (b.items || []).filter(Boolean);
      if (!items.length) return null;
      return (
        <section className="b-block">
          <h3>{b.title || '광고'}</h3>
          <ul className="b-notice">
            {items.map((t, idx) => (
              <li key={idx}>{t}</li>
            ))}
          </ul>
        </section>
      );
    }
    case 'text':
      if (!b.body) return null;
      return (
        <section className="b-block">
          {b.title && <h3>{b.title}</h3>}
          <p className="pre">{b.body}</p>
        </section>
      );
    case 'image':
      if (!b.url) return null;
      return (
        <section className="b-block">
          {b.title && <h3>{b.title}</h3>}
          <img src={b.url} alt={b.caption || b.title || '이미지'} style={{ borderRadius: 12, width: '100%' }} />
          {b.caption && <p className="muted small mt-8 center">{b.caption}</p>}
        </section>
      );
    default:
      return null;
  }
}
