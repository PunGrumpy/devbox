/* eslint-disable */
const Image = ({ src, unoptimized: _, priority: __, ...rest }: any) => <img {...rest} src={typeof src === "string" ? src : ""} />;
export default Image;
