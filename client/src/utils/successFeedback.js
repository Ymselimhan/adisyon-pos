// Web Audio API ile harici ses dosyasına ihtiyaç duymadan
// kasa onay / bildirim sesi üretir (Pi 5, PC ve mobilde %100 çevrimdışı çalışır).

let sharedAudioCtx = null;

function getAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
}

export function playApprovalSound(type = 'cash') {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;

        if (type === 'cancel') {
            // İptal / İade için aşağı inen yumuşak ton (E5 -> C5)
            const notes = [659.25, 523.25];
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(freq, now + idx * 0.09);

                gain.gain.setValueAtTime(0.001, now + idx * 0.09);
                gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.09 + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.24);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + idx * 0.09);
                osc.stop(now + idx * 0.09 + 0.25);
            });
            return;
        }

        if (type === 'order') {
            // Sipariş / Harcama için temiz çift nota (G5 -> C6)
            const notes = [783.99, 1046.50];
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now + idx * 0.085);

                gain.gain.setValueAtTime(0.001, now + idx * 0.085);
                gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.085 + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.24);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + idx * 0.085);
                osc.stop(now + idx * 0.085 + 0.25);
            });
            return;
        }

        // Ödeme / Kasa onay sesi (Parlak üçlü akor çınlaması: E5 -> B5 -> E6)
        const notes = [659.25, 987.77, 1318.51];
        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = idx === 2 ? 'triangle' : 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.065);

            gain.gain.setValueAtTime(0.001, now + idx * 0.065);
            gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.065 + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.32);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.065);
            osc.stop(now + idx * 0.065 + 0.34);
        });
    } catch {
        // Tarayıcı ses izni kısıtlıysa sessizce devam et
    }
}

export function triggerSuccessFeedback({
    title = 'Ödeme Alındı!',
    subtitle = '',
    amount = '',
    duration = 850,
    sound = 'cash'
} = {}) {
    playApprovalSound(sound);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent('pos-success-feedback', {
                detail: {
                    id: Date.now() + Math.random(),
                    title,
                    subtitle,
                    amount,
                    duration
                }
            })
        );
    }
}
