export const getSpikeSensorFreshness = (receivedAt, now, requestSource) => {
    if (!Number.isFinite(receivedAt) || !Number.isFinite(now) || receivedAt > now) return 'waiting';
    const age = now - receivedAt;
    if (requestSource === 'display') {
        // A UI-only read can legitimately span the bounded 250 ms LWP3 read
        // timeout plus one retry. Keep the last measurement visible through
        // that single recovery window without relaxing Scratch reporter age.
        if (age <= 300) return 'healthy';
        if (age <= 1000) return 'delayed';
        return 'stopped';
    }
    const active = requestSource === true || requestSource === 'scratch';
    if (active) {
        if (age <= 150) return 'healthy';
        if (age <= 300) return 'delayed';
        return 'stopped';
    }
    return age <= 500 ? 'healthy' : 'stale';
};

export const isSpikeSensorSampleUsable = freshness =>
    freshness === 'healthy' || freshness === 'delayed';
