function friendlyError(error) {
  const code = error.code || error.name;
  const status = error.$metadata?.httpStatusCode || error.status;
  if (status === 407) return '代理认证失败，请检查网络设置中的账号和密码';
  const codes = {
    AccessDenied: '没有访问权限，请检查 RAM / IAM 授权、Bucket 和 Region',
    InvalidAccessKeyId: 'AccessKey ID 无效，请检查连接信息',
    SignatureDoesNotMatch: '签名验证失败，请检查密钥和 Region',
    SecurityTokenExpired: 'STS 凭据已过期，请重新创建连接',
    InvalidSecurityToken: 'STS Token 无效，请检查临时凭据',
    NoSuchBucket: 'Bucket 不存在，请检查名称和 Region',
    NoSuchKey: '文件已不存在，请刷新列表',
    NotFound: '对象不存在，请刷新列表',
    PreconditionFailed: '同名文件已存在，本次上传未覆盖',
    ConditionalRequestConflict: '对象写入冲突，本次上传未覆盖，请刷新后重试',
    ExpiredToken: '临时凭据已过期，请重新创建连接',
    InvalidToken: 'Session Token 无效，请检查临时凭据',
    PermanentRedirect: 'Endpoint 或 Region 不匹配，请检查服务地址',
    AuthorizationHeaderMalformed: '签名地域不匹配，请检查 Region',
    NotImplemented: '此服务不支持所需的 S3 操作或条件写入，未执行兼容性降级',
    AccessControlListNotSupported: '该存储桶已禁用 ACL，请使用服务端 Bucket Policy 管理访问权限',
    BucketNotEmpty: '存储桶非空，请先处理对象、历史版本及未完成分片',
    BucketAlreadyExists: 'Bucket 名称已被占用，请更换名称',
    BucketAlreadyOwnedByYou: '该 Bucket 已存在，请刷新存储桶列表',
    ENOTFOUND: '无法解析 Endpoint，请检查服务地址',
    ECONNREFUSED: '无法连接存储服务，请检查地址、端口及服务状态',
    ETIMEDOUT: '连接超时，请检查网络后重试',
    FileAlreadyExists: '同名文件已存在，本次上传未覆盖',
    ObjectAlreadyExists: '同名对象已存在，本次上传未覆盖',
    RequestError: '无法连接存储服务，请检查网络和 Endpoint',
    ConnectionTimeoutError: '连接超时，请检查网络后重试',
    ENOENT: '本地文件不存在或已被移动',
    EACCES: '无法访问本地文件，请检查目录权限',
    EEXIST: '目标文件已存在，请重新选择保存位置',
  };
  if (codes[code]) return codes[code];
  if (status)
    return `存储请求失败（${/^[a-zA-Z0-9_]+$/.test(code || '') ? code : status}），请检查连接配置与权限`;
  if (error.$metadata) return 'S3 请求失败，请检查连接配置与服务端权限';
  // SDK error messages can include signed requests; never pass them to the renderer.
  if (error.name !== 'Error' || /https?:|accesskey|signature/i.test(error.message || ''))
    return '操作失败，请检查网络、连接配置和文件权限';
  return (error.message || '操作失败，请重试').slice(0, 240);
}
module.exports = { friendlyError };
