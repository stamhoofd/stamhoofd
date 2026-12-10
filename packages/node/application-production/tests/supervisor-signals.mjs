export default {
    name: 'supervisor-signal-test',
    async start(lifecycle) {
        const keepAlive = setInterval(() => {}, 1000);
        if (process.argv[3] === 'graceful') {
            const stop = async () => {
                clearInterval(keepAlive);
                await lifecycle.close();
                process.exit(0);
            };
            process.once('SIGINT', stop);
            process.once('SIGTERM', stop);
        }
        await lifecycle.ready();
        process.send('ready');
    },
};
