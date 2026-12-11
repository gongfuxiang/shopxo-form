import axios, { InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import { ElMessage, ElMessageBox, type MessageHandler } from 'element-plus';
import { get_cookie } from './index';
import { get_type } from './common';
import { get_login_failure_jump } from './login-jump';

// 提示拦截

let messageInstance: MessageHandler;
const message_error = (info: string) => {
    if (messageInstance) {
        messageInstance.close();
    }
    messageInstance = ElMessage.error({
        type: 'error',
        message: info,
        duration: 30000,
        showClose: true,
    });
};

// 创建一个状态变量来跟踪是否已经弹出了退出登录的弹窗
const isLogoutModalShown = ref(true);

// 用于存储每个请求的CancelToken
const pendingRequests = new Map();
// 不需要认证的接口
const release_url = ['attachmentapi/attachmentupload'];
// 创建 axios 实例
let pro_url = window.location.origin;
const s_index = window.location.href.lastIndexOf('?s=');
if (s_index !== -1) {
    const before_query = window.location.href.substring(0, s_index);
    const slash_index = before_query.lastIndexOf('/');
    pro_url = slash_index !== -1 ? before_query.substring(0, slash_index) : before_query;
} else {
    const php_index = window.location.href.lastIndexOf('.php');
    if (php_index !== -1) {
        pro_url = window.location.href.substring(0, php_index);
    }
}
const service = axios.create({
    baseURL: import.meta.env.DEV ? import.meta.env.VITE_APP_BASE_API_PHP : pro_url + '/api.php?s=',
    timeout: 60000,
    headers: { 'Content-Type': 'application/json;charset=utf-8', 'X-Requested-With': 'XMLHttpRequest' },
});
/** @ts-ignore  */
// 请求拦截器
service.interceptors.request.use(
    async (config: InternalAxiosRequestConfig) => {
        // 如果是本地则使用静态tonken如果是线上则使用cookie的token
        // 如果是shop认为是多商户插件使用user_info的cookie
        const cookie = get_type() == 'shop' ? get_cookie('user_info') : get_cookie('admin_info');
        const symbol = config.url?.includes('?') ? '&' : '?';
        if (import.meta.env.DEV) {
            let temp_data = await import('../../temp.d');
            config.url = config.url + symbol + 'token=' + temp_data.default.temp_token;
        } else {
            if (cookie && cookie !== null && cookie !== 'null') {
                config.url = config.url + '&token=' + (JSON.parse(cookie) !== 'null' ? JSON.parse(cookie)?.token : '');
            }
        }
        // 判断是否是包含不需要认证的接口
        const release_list = release_url.filter(item => config.url?.includes(item));
        if (release_list.length === 0) {
            // 检查是否有相同请求正在进行，如果有则取消, 防止重复请求导致返回数据有误
            if (pendingRequests.has(config.url)) {
                const cancelToken = pendingRequests.get(config.url);
                cancelToken.cancel('canceled');
                pendingRequests.delete(config.url);
            }
            // 创建一个新的 CancelToken
            const source = axios.CancelToken.source();
            config.cancelToken = source.token;
            pendingRequests.set(config.url, source);
        }
        return config;
    },
    (error: any) => {
        return Promise.reject(error);
    }
);
// 响应拦截器
service.interceptors.response.use(
    (response: AxiosResponse) => {
        // 请求完成后，从pendingRequests中移除
        pendingRequests.delete(response.config.url);
        if (response.config.url?.includes('?s=user/userverifyentry')) {
            return response.request.responseURL;
        } else {
            const { code, msg, message, data} = response.data; 
            if (code == 0) {
                return response.data;
            } else if (code == -400) {
                if (isLogoutModalShown.value) {
                    isLogoutModalShown.value = false;
                    ElMessageBox.alert(msg, '温馨提示', {
                        confirmButtonText: '确定',
                        showClose: false,
                        type: 'warning',
                    }).then(() => {
                        localStorage.clear(); // @vueuse/core 自动导入
                        // 优先读初始化 config.login_url/logout_url（插件钩子可覆盖）
                        const jump = get_login_failure_jump(data);
                        if (jump) {
                            window.location.href = jump;
                        } else {
                            window.location.reload();
                        }
                    });
                }
                // 必须 reject，否则业务 .then 会当成成功；上传失败也会冒空错误
                return Promise.reject('login_failure');
            } else {
                message_error(msg || message || '系统出错');
                return Promise.reject(msg || message || '系统出错');
                // return Promise.reject(new Error(msg || 'Error'));
            }
        }
    },
    (error: any) => {
        if (error.response && error.response.data) {
            const { msg, message } = error.response.data;
            message_error(msg || message || '系统出错');
        } else if (error.message == 'canceled') {
            console.log('请求已取消');
        } else {
            message_error(error.message);
        }

        return Promise.reject(error.message);
    }
);

// 导出 axios 实例
export default service;
