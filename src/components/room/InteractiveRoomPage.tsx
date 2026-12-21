import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { CatProfile } from '../../types/cat';
import { FirstPersonCanvas } from './FirstPersonCanvas';

interface InteractiveRoomPageProps {
  cats: CatProfile[];
}

export function InteractiveRoomPage({ cats }: InteractiveRoomPageProps) {
  const { id } = useParams<{ id: string }>();

  const roomProfiles = useMemo(() => {
    const primary = cats.find((c) => c.id === id);
    if (!primary) return [];
    if (primary.bonded_partner_id) {
      const partner = cats.find((c) => c.id === primary.bonded_partner_id);
      if (partner) return [primary, partner];
    }
    return [primary];
  }, [cats, id]);

  if (roomProfiles.length === 0) {
    return (
      <div className="page-main">
        <div className="card-panel" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <h1>Interaction Room Not Found</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Select a cat from the Digital Shelter to step into their interaction room.
          </p>
          <Link to="/" className="btn btn-primary">
            <ArrowLeft size={16} aria-hidden="true" />
            Return to Digital Shelter
          </Link>
        </div>
      </div>
    );
  }

  return <FirstPersonCanvas profiles={roomProfiles} />;
}
