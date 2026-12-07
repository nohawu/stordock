let aliyun = null;
let s3 = null;

function providerFor(connection) {
  if (connection.provider === 's3') {
    if (!s3) {
      const { S3Provider } = require('./s3.cjs');
      s3 = new S3Provider();
    }
    return s3;
  }
  if (!connection.provider || connection.provider === 'aliyun') {
    if (!aliyun) {
      const { AliyunProvider } = require('./oss.cjs');
      aliyun = new AliyunProvider();
    }
    return aliyun;
  }
  throw new Error('不支持的存储服务类型');
}

function clearClientCaches() {
  if (aliyun) require('./oss.cjs').clearOssClientCache();
  if (s3) require('./s3.cjs').clearS3ClientCache();
}

module.exports = { providerFor, clearClientCaches };
