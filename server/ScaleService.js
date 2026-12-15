const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

class ScaleService {
    constructor(io) {
        this.io = io;
        this.port = null;
        this.parser = null;
        this.isSimulating = false;
        this.simulationInterval = null;
        this.currentWeight = 0;
        this.lastStableWeight = 0;

        // Default Config
        this.config = {
            path: 'COM3', // Default, configurable via API
            baudRate: 9600
        };
    }

    // Gerçek Bağlantıyı Başlat
    connect(path) {
        if (this.isSimulating) this.stopSimulation();
        if (this.port && this.port.isOpen) this.port.close();

        if (path) this.config.path = path;

        console.log(`[ScaleService] Connecting to ${this.config.path}...`);

        try {
            this.port = new SerialPort({ path: this.config.path, baudRate: this.config.baudRate, autoOpen: false });
            this.parser = this.port.pipe(new ReadlineParser({ delimiter: '\r\n' }));

            this.port.open((err) => {
                if (err) {
                    console.error('[ScaleService] Error opening port:', err.message);
                    this.io.emit('scale-status', { status: 'error', message: err.message });
                    return;
                }
                console.log('[ScaleService] Port open.');
                this.io.emit('scale-status', { status: 'connected', path: this.config.path });
            });

            this.parser.on('data', (data) => {
                // Parse weight from common scale format (e.g., "ST,GS,+ 1.235kg")
                // Format değişebilir, genelde regex ile sayı yakalamak en iyisidir.
                // Örnek veri: "12.345" veya "NET: 12.345kg"
                const weight = this.parseWeight(data);
                if (weight !== null) {
                    this.currentWeight = weight;
                    this.io.emit('scale-reading', { weight: this.currentWeight, unit: 'kg', stable: true });
                }
            });

            this.port.on('close', () => {
                console.log('[ScaleService] Port closed.');
                this.io.emit('scale-status', { status: 'disconnected' });
            });

        } catch (error) {
            console.error('[ScaleService] Setup error:', error.message);
            this.io.emit('scale-status', { status: 'error', message: error.message });
        }
    }

    parseWeight(data) {
        // Basit regex ile sayı ve noktayı yakala
        const match = data.match(/([\d.]+)/);
        if (match) {
            return parseFloat(match[1]);
        }
        return null;
    }

    toggleSimulation(enable) {
        if (enable) {
            console.log('[ScaleService] Starting simulation mode...');
            if (this.port && this.port.isOpen) this.port.close();
            this.isSimulating = true;
            this.io.emit('scale-status', { status: 'simulating' });

            if (this.simulationInterval) clearInterval(this.simulationInterval);
            this.simulationInterval = setInterval(() => {
                // Rastgele ağırlık değişimi (0.5kg - 5.0kg arası)
                // Sabit durması için de şans verelim
                if (Math.random() > 0.7) {
                    this.currentWeight = (Math.random() * 4.5 + 0.5).toFixed(3);
                }
                this.io.emit('scale-reading', { weight: parseFloat(this.currentWeight), unit: 'kg', stable: true });
            }, 500); // Saniyede 2 kez veri gönder
        } else {
            this.stopSimulation();
        }
    }

    stopSimulation() {
        console.log('[ScaleService] Stopping simulation...');
        this.isSimulating = false;
        if (this.simulationInterval) clearInterval(this.simulationInterval);
        this.io.emit('scale-status', { status: 'disconnected' });
    }
}

module.exports = ScaleService;
