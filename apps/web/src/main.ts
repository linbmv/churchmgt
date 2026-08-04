import { createApp } from 'vue';
import { Locale } from 'vant';
import vantZhCN from 'vant/es/locale/lang/zh-CN';
import { registerSW } from 'virtual:pwa-register';

import 'ant-design-vue/dist/reset.css';
import 'vant/lib/index.css';

import App from './App.vue';
import { router, startDeviceRouteSync } from './router';
import { pinia } from './stores';
import './styles/index.css';

Locale.use('zh-CN', vantZhCN);
registerSW({ immediate: true });

const app = createApp(App);

app.use(pinia);
app.use(router);
app.mount('#app');

void router.isReady().then(() => {
  startDeviceRouteSync(router);
});
