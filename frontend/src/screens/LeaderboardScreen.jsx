import React, { useState } from 'react';
import FamilyProfile from '../components/FamilyProfile';
import SupporterStar from '../components/SupporterStar';
import { ProfileAvatar, ProfileName } from '../components/ProfileCustomization';
import { useTabData } from '../hooks/tabData';

function formatAge(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  return `${d}d ${h}h`;
}

function RankBadge({ rank }) {
  if (rank === 1) return <span className="lb-rank gold">🥇</span>;
  if (rank === 2) return <span className="lb-rank silver">🥈</span>;
  if (rank === 3) return <span className="lb-rank bronze">🥉</span>;
  return <span className="lb-rank">#{rank}</span>;
}

function formatGiftCount(count) {
  const value = Number(count || 0);
  return `${value} gift${value === 1 ? '' : 's'}`;
}

function FamilyLeaderboardTab({ rows, onSelectFamily }) {
  if (rows.length === 0) return (
    <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-hint)' }}>No families yet!</div>
  );

  return (
    <div>
      {rows.map((f, i) => (
        <div key={f.id} onClick={() => onSelectFamily && onSelectFamily(f.id)}
          style={{ display: 'flex', alignItems: 'center', gap: 10,
          padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
          <div style={{ fontSize: 20, width: 30, textAlign: 'center', flexShrink: 0, fontWeight: 700,
            color: 'var(--text-hint)' }}>
            {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '#' + (i+1)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)', overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-hint)', marginTop: 2 }}>
              {f.member_count} member{f.member_count !== 1 ? 's' : ''}
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--accent)' }}>✦ {f.total_coins_spent}</div>
            <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 2 }}>🎁 {f.total_gifts_sent} gifts</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function LeaderboardList({ rows, type, onViewProfile }) {
  if (!rows.length) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-hint)' }}>
        No entries yet — be the first!
      </div>
    );
  }
  return (
    <div>
      {rows.map((row, i) => (
        <div
          key={row.id}
          className="lb-row"
          style={{ cursor: 'pointer' }}
          onClick={() => onViewProfile(row.id)}
        >
          <RankBadge rank={i + 1} />
          <ProfileAvatar user={row} size={42} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, fontWeight: 600, fontSize: 14 }}>
              <ProfileName user={row} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} />
              <SupporterStar user={row} size={12} />
            </div>
            {row.username && (
              <div style={{ fontSize: 12, color: 'var(--text-hint)' }}>@{row.username}</div>
            )}
          </div>
          {type === 'longevity' ? (
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)' }}>{formatAge(row.age_seconds)}</div>
              <div style={{ fontSize: 11, color: row.alive ? 'var(--accent)' : 'var(--danger)' }}>
                {row.alive ? '💚 alive' : '💀 passed'}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--accent)' }}>
                ✦ {row.gift_value || 0}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-hint)', marginTop: 2 }}>
                {formatGiftCount(row.gift_count)}
              </div>
            </div>
          )}
          <span style={{ fontSize: 12, color: 'var(--text-hint)', marginLeft: 4 }}>→</span>
        </div>
      ))}
    </div>
  );
}

function Board({ source, type, onViewProfile, onSelectFamily }) {
  const { data: rows, failed, retry } = useTabData(source);
  if (failed) return <button type="button" className="btn btn-secondary btn-full" onClick={retry}>Retry loading ranks</button>;
  if (!rows) return (
    <div role="status" aria-label="Loading ranks">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="lb-row" aria-hidden="true">
          <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--border)' }} />
          <div style={{ width: '44%', height: 12, borderRadius: 6, background: 'var(--border)' }} />
        </div>
      ))}
    </div>
  );
  return type === 'families'
    ? <FamilyLeaderboardTab rows={rows} onSelectFamily={onSelectFamily} />
    : <LeaderboardList rows={rows} type={type} onViewProfile={onViewProfile} />;
}

export default function LeaderboardScreen({ boards, onViewProfile }) {
  const [activeTab, setActiveTab] = useState('longevity');
  const [viewingFamilyId, setViewingFamilyId] = useState(null);

  if (viewingFamilyId) return (
    <FamilyProfile
      familyId={viewingFamilyId}
      onBack={() => setViewingFamilyId(null)}
      onViewProfile={onViewProfile}
    />
  );

  return (
    <div style={{ paddingBottom: 16 }}>
      <div className="page-header">Leaderboard 🏆</div>
      <div className="inner-tabs">
        <button className={`inner-tab${activeTab === 'longevity' ? ' active' : ''}`} onClick={() => setActiveTab('longevity')}>
          ⏳ Longest Alive
        </button>
        <button className={`inner-tab${activeTab === 'gifts' ? ' active' : ''}`} onClick={() => setActiveTab('gifts')}>
          🎁 Top Giftees
        </button>
        <button className={`inner-tab${activeTab === 'families' ? ' active' : ''}`} onClick={() => setActiveTab('families')}>
          👨‍👩‍👧 Families
        </button>
      </div>
      <Board key={activeTab} source={boards[activeTab]} type={activeTab}
        onViewProfile={onViewProfile} onSelectFamily={setViewingFamilyId} />
    </div>
  );
}
