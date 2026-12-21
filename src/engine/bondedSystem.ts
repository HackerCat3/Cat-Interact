import type { CatRuntimeEntity } from '../types/cat';
import { soundEngine } from './soundEngine';

/**
 * Bonded Pair System:
 * 1. Social Buffering (Amos -> Peaches, Laura -> Winnie):
 *    When Partner A is calm & nearby, Partner B gets +35% trustGainMult and faster stress decay.
 * 2. Mutual Grooming (Licking) & Cuddling:
 *    Calm bonded partners periodically walk up to each other to gently lick/groom each other's ears
 *    and curl up side-by-side cuddling, lowering both cats' stress visibly!
 * 3. Jealousy Interrupt (Onyx -> Needo):
 *    If the player pets Partner A > 3s, a jealous partner trots into view and meows for attention.
 */
export function updateBondedDynamics(
  cats: CatRuntimeEntity[],
  playerX: number,
  playerZ: number,
  dt: number,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): void {
  if (cats.length < 2) {
    if (cats[0]) cats[0].socialBuffActive = false;
    return;
  }

  const prevBuffed = new Map(cats.map((c) => [c.profile.id, c.socialBuffActive]));
  for (const cat of cats) {
    cat.socialBuffActive = false;
  }

  const processedPairs = new Set<string>();

  for (let i = 0; i < cats.length; i++) {
    const a = cats[i];
    const partnerId = a.profile.bonded_partner_id;
    if (!partnerId) continue;
    const b = cats.find((c) => c.profile.id === partnerId);
    if (!b) continue;

    const dist = Math.hypot(a.x - b.x, a.z - b.z);

    // 1. Social Buffering
    const partnerACalm =
      (a.stats.trust > 40 || (a.brain.isSocialAnchor && a.stats.trust > 15)) &&
      a.stats.stress < 42 &&
      a.state !== 'FLEEING' &&
      a.state !== 'OVERSTIMULATED' &&
      a.state !== 'STRESSED_DIARRHEA';

    if (partnerACalm && dist <= 3.5) {
      const wasBuffed = Boolean(prevBuffed.get(b.profile.id));
      b.socialBuffActive = true;
      b.stats.stress = Math.max(0, b.stats.stress - 3.5 * dt);
      if (!wasBuffed && b.brain.isBondedDependent) {
        emitEmote(b.profile.id, '💞', `*feels braver near ${a.profile.name}*`);
      }
    }

    // 2. Bonded Pair Mutual Grooming (Licking) & Cuddling!
    // ANY bonded cat (shy or extroverted!) will happily groom/lick their partner's ears and cuddle.
    const pairKey = [a.profile.id, b.profile.id].sort().join('|');
    const idleStates = new Set(['WATCHING', 'ON_CAT_BED', 'SLEEPING']);
    if (
      !processedPairs.has(pairKey) &&
      idleStates.has(a.state) &&
      idleStates.has(b.state) &&
      a.bondedActionCooldown <= 0 &&
      b.bondedActionCooldown <= 0 &&
      a.stats.stress < 52 &&
      b.stats.stress < 52 &&
      !a.isBeingPetted &&
      !b.isBeingPetted
    ) {
      processedPairs.add(pairKey);
      // Equal 50/50 chance for EITHER partner (including shy cats like Needo, Peaches, Winnie!) to groom the other!
      const groomer = Math.random() < 0.5 ? a : b;
      const receiver = groomer === a ? b : a;

      groomer.state = 'GROOMING_PARTNER';
      groomer.stateTimer = 9.5;
      groomer.bondedActionCooldown = 34;

      receiver.state = 'CUDDLING_PARTNER';
      receiver.stateTimer = 24;
      receiver.bondedActionCooldown = 34;

      emitEmote(groomer.profile.id, '💞', `*gently licks ${receiver.profile.name}'s ears*`);
    }

    // 3. Jealousy Interrupt
    if (
      b.brain.jealousyTrigger &&
      a.isBeingPetted &&
      a.pettedDuration > 3.0 &&
      !b.jealousyActive &&
      b.state !== 'HELD' &&
      b.state !== 'STRESSED_DIARRHEA' &&
      b.state !== 'OVERSTIMULATED'
    ) {
      b.jealousyActive = true;
      b.y = 0;
      b.state = 'APPROACHING';
      b.targetX = playerX;
      b.targetZ = Math.max(2.3, playerZ + 2.3);
      b.stateTimer = 5.0;
      soundEngine.playMeow(true, {
        sizeScale: b.profile.visual_config.size_scale,
        seed: b.profile.id,
        mood: 'demand',
      });
      emitEmote(b.profile.id, '🎵', `*MEOW! ${b.profile.name} barges in for pets!*`);
    }
  }
}
