// Sensor values are cached from unsolicited hub notifications. Scratch and UI
// share the same sample and neither consumer changes the hub's stream.
export const getSpikeSensorFreshness = (receivedAt, now, source) => {
    if (!Number.isFinite(receivedAt) || receivedAt <= 0 || !Number.isFinite(now) || receivedAt > now) return 'waiting';

    // LWP3 delta notifications may be silent indefinitely while a sensor is
    // stationary. Attachment/session changes invalidate these samples.
    if (source === 'essential-notification' || source === 'change-notification') return 'healthy';

    const maxAge = source === 'prime-controller-notification' ? 1500 : 500;
    return now - receivedAt <= maxAge ? 'healthy' : 'stopped';
};

export const isSpikeSensorSampleUsable = freshness => freshness === 'healthy';
