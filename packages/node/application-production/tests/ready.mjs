export default {
    name: 'exception-configuration-test',
    async start(lifecycle) {
        await lifecycle.ready();
        process.stdout.write('ready\n');
        await lifecycle.close();
    },
};
