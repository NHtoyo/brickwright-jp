import {getSpikeSensorFreshness, isSpikeSensorSampleUsable} from '../../../src/lib/spike-sensor-freshness';

describe('SPIKE sensor freshness', () => {
    test('keeps missing samples unavailable and applies the Prime notification limit', () => {
        expect(getSpikeSensorFreshness(null, 1000, 'prime-notification')).toBe('waiting');
        expect(getSpikeSensorFreshness(900, 1000, 'prime-notification')).toBe('healthy');
        expect(getSpikeSensorFreshness(500, 1000, 'prime-notification')).toBe('healthy');
        expect(getSpikeSensorFreshness(500, 2000, 'prime-controller-notification')).toBe('healthy');
        expect(getSpikeSensorFreshness(499, 1000, 'prime-notification')).toBe('stopped');
        expect(getSpikeSensorFreshness(499, 2000, 'prime-controller-notification')).toBe('stopped');
        expect(isSpikeSensorSampleUsable('healthy')).toBe(true);
        expect(isSpikeSensorSampleUsable('stopped')).toBe(false);
    });

    test('retains a stationary Essential delta-notification sample while its attachment remains current', () => {
        expect(getSpikeSensorFreshness(1, 1000, 'essential-notification')).toBe('healthy');
        expect(getSpikeSensorFreshness(1, 60_000, 'essential-notification')).toBe('healthy');
        expect(getSpikeSensorFreshness(0, 60_000, 'essential-notification')).toBe('waiting');
        expect(getSpikeSensorFreshness(2, 1, 'essential-notification')).toBe('waiting');
    });
});
